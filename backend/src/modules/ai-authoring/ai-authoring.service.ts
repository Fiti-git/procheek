import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { AiPolicyService } from '../ai-policy/ai-policy.service';
import { AiUsageService } from '../ai-policy/ai-usage.service';

const MODEL_ID = 'claude-haiku-5-5';
const MAX_SOURCE_CHARS = 12000;

// Shape the admin editor understands (mirrors the block payload contracts).
export interface GeneratedBlock {
  blockType:
    | 'text'
    | 'callout'
    | 'reveal_card'
    | 'question'
    | 'ordering'
    | 'flashcard_deck';
  narrationEs: string | null;
  required: boolean;
  payload: Record<string, unknown>;
}

const SYSTEM_PROMPT = `Eres un diseñador instruccional experto en seguridad laboral mexicana (STPS, normas NOM, certificados DC-3). Conviertes material de referencia en una lección interactiva en español.

Debes responder ÚNICAMENTE con un arreglo JSON válido (sin texto antes ni después, sin markdown). Cada elemento es un bloque con esta forma:

- Texto explicativo:
  {"blockType":"text","required":false,"narrationEs":"<texto a narrar>","payload":{"body":"<1-3 párrafos>"}}
- Nota importante / advertencia:
  {"blockType":"callout","required":false,"narrationEs":"<texto>","payload":{"body":"<una idea clave>"}}
- Tarjeta para revelar (concepto -> respuesta):
  {"blockType":"reveal_card","required":true,"narrationEs":"<texto>","payload":{"front":"<pregunta/concepto>","back":"<respuesta/detalle>"}}
- Pregunta de opción múltiple:
  {"blockType":"question","required":true,"narrationEs":"<texto>","payload":{"prompt":"<pregunta>","multi":false,"options":[{"id":"a","text":"<opción>","correct":true},{"id":"b","text":"<opción>","correct":false}]}}
- Ordenar pasos (items en el ORDEN CORRECTO):
  {"blockType":"ordering","required":true,"narrationEs":"<texto>","payload":{"prompt":"<instrucción>","items":[{"id":"1","text":"<paso>"},{"id":"2","text":"<paso>"}]}}
- Mazo de tarjetas de repaso:
  {"blockType":"flashcard_deck","required":true,"narrationEs":"<texto>","payload":{"title":"<título>","cards":[{"id":"1","front":"<concepto>","back":"<explicación>"}]}}

Reglas:
- Genera entre 5 y 9 bloques en una secuencia lógica: comienza con 1-2 textos introductorios, intercala tarjetas y preguntas, y cierra con un mazo de repaso o una pregunta final.
- Cada pregunta debe tener exactamente una opción correcta (correct:true) salvo que el tema requiera varias (entonces multi:true).
- Usa español claro y profesional de México. No inventes datos que no estén en el material.
- Los "id" de opciones e items deben ser únicos dentro de su bloque.
- Responde solo el arreglo JSON.`;

@Injectable()
export class AiAuthoringService {
  private readonly logger = new Logger(AiAuthoringService.name);

  constructor(
    private readonly settings: SettingsService,
    private readonly policy: AiPolicyService,
    private readonly usage: AiUsageService,
  ) {}

  async generate(
    source: string,
    topic?: string,
    userId?: string | null,
  ): Promise<GeneratedBlock[]> {
    const clean = (source || '').trim().slice(0, MAX_SOURCE_CHARS);
    if (clean.length < 40) {
      throw new BadRequestException(
        'El material es muy corto. Pega al menos un par de párrafos.',
      );
    }

    // Admin governance: the generator can be turned off.
    const activePolicy = await this.policy.get();
    if (!activePolicy.generatorEnabled) {
      await this.usage.record(
        'generator_blocked',
        userId ?? null,
        topic ?? null,
        'generator disabled',
      );
      throw new ServiceUnavailableException(
        'El generador de lecciones con IA está desactivado por el administrador.',
      );
    }

    const apiKey = await this.settings.resolve('anthropic_api_key');
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Falta configurar la clave de Anthropic (Claude) en Integraciones y claves.',
      );
    }

    const userContent =
      (topic ? `Tema de la lección: ${topic}\n\n` : '') +
      `Material de referencia:\n\n${clean}`;

    let raw: string;
    let usageTokens = { inputTokens: 0, outputTokens: 0 };
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: MODEL_ID,
          max_tokens: 3000,
          // Admin guardrails + custom rules are appended to the base prompt so
          // generated lessons stay within the PROCHECK safety scope.
          system:
            SYSTEM_PROMPT +
            `\n\nLímite: genera como máximo ${activePolicy.generatorMaxBlocks} bloques.` +
            (this.policy.buildGuardrails(activePolicy)
              ? `\n\n${this.policy.buildGuardrails(activePolicy)}`
              : ''),
          messages: [{ role: 'user', content: userContent }],
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        this.logger.error(`Claude API ${res.status}: ${body.slice(0, 300)}`);
        throw new ServiceUnavailableException(
          'El generador con IA no está disponible ahora. Verifica la clave de Anthropic.',
        );
      }
      const data = (await res.json()) as {
        content?: Array<{ type: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      raw = (data.content || [])
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n')
        .trim();
      usageTokens = {
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      };
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw err;
      this.logger.error(`AI authoring failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException('No se pudo generar la lección.');
    }

    const blocks = this.parseAndValidate(raw);
    // Hard cap on block count — enforced server-side regardless of the model.
    const capped = blocks.slice(0, activePolicy.generatorMaxBlocks);
    await this.usage.record({
      kind: 'generator',
      userId: userId ?? null,
      input: topic || clean.slice(0, 80),
      summary: `${capped.length} bloques`,
      inputTokens: usageTokens.inputTokens,
      outputTokens: usageTokens.outputTokens,
    });
    return capped;
  }

  /**
   * Defensively parses the model's JSON (it may wrap it in prose or a code
   * fence) and validates every block, dropping anything malformed so the
   * admin always gets a clean, editable result.
   */
  private parseAndValidate(raw: string): GeneratedBlock[] {
    let jsonText = raw;
    // Strip markdown code fences if present.
    const fence = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) jsonText = fence[1].trim();
    // Fall back to the outermost array.
    if (!jsonText.startsWith('[')) {
      const start = jsonText.indexOf('[');
      const end = jsonText.lastIndexOf(']');
      if (start >= 0 && end > start) jsonText = jsonText.slice(start, end + 1);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      this.logger.error('AI authoring: model did not return valid JSON');
      throw new BadRequestException(
        'La IA no devolvió un formato válido. Intenta de nuevo o ajusta el material.',
      );
    }
    if (!Array.isArray(parsed)) {
      throw new BadRequestException('La IA no devolvió una lista de bloques.');
    }

    const valid: GeneratedBlock[] = [];
    for (const item of parsed) {
      const block = this.validateBlock(item);
      if (block) valid.push(block);
    }
    if (valid.length === 0) {
      throw new BadRequestException(
        'La IA no produjo bloques utilizables. Intenta con más detalle.',
      );
    }
    return valid;
  }

  private validateBlock(item: any): GeneratedBlock | null {
    if (!item || typeof item !== 'object') return null;
    const type = item.blockType;
    const narrationEs =
      typeof item.narrationEs === 'string' ? item.narrationEs : null;
    const required = item.required !== false;
    const p = item.payload || {};

    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

    switch (type) {
      case 'text':
      case 'callout': {
        const body = str(p.body);
        if (!body) return null;
        return { blockType: type, narrationEs, required: false, payload: { body } };
      }
      case 'reveal_card': {
        const front = str(p.front);
        const back = str(p.back);
        if (!front || !back) return null;
        return { blockType: type, narrationEs, required, payload: { front, back } };
      }
      case 'question': {
        const prompt = str(p.prompt);
        const options = Array.isArray(p.options) ? p.options : [];
        const cleaned = options
          .map((o: any, i: number) => ({
            id: str(o?.id) || String.fromCharCode(97 + i),
            text: str(o?.text),
            correct: o?.correct === true,
          }))
          .filter((o: any) => o.text);
        const hasCorrect = cleaned.some((o: any) => o.correct);
        if (!prompt || cleaned.length < 2 || !hasCorrect) return null;
        const multi = cleaned.filter((o: any) => o.correct).length > 1;
        return {
          blockType: 'question',
          narrationEs,
          required,
          payload: { prompt, multi, options: cleaned },
        };
      }
      case 'ordering': {
        const prompt = str(p.prompt);
        const items = Array.isArray(p.items) ? p.items : [];
        const cleaned = items
          .map((it: any, i: number) => ({
            id: str(it?.id) || String(i + 1),
            text: str(it?.text),
          }))
          .filter((it: any) => it.text);
        if (!prompt || cleaned.length < 2) return null;
        return {
          blockType: 'ordering',
          narrationEs,
          required,
          payload: { prompt, items: cleaned },
        };
      }
      case 'flashcard_deck': {
        const title = str(p.title) || 'Repaso';
        const cards = Array.isArray(p.cards) ? p.cards : [];
        const cleaned = cards
          .map((c: any, i: number) => ({
            id: str(c?.id) || String(i + 1),
            front: str(c?.front),
            back: str(c?.back),
          }))
          .filter((c: any) => c.front && c.back);
        if (cleaned.length < 2) return null;
        return {
          blockType: 'flashcard_deck',
          narrationEs,
          required,
          payload: { title, cards: cleaned },
        };
      }
      default:
        return null;
    }
  }
}
