import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SettingsService } from '../settings/settings.service';
import { AiPolicyService } from '../ai-policy/ai-policy.service';
import { AiUsageService } from '../ai-policy/ai-usage.service';
import { Course } from '../courses/course.entity';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { ModuleBlock } from '../courses/module-block.entity';

const MODEL_ID = 'claude-haiku-5-5';

/**
 * Greetings / chatty lead-ins the generator sometimes copies out of a lesson's
 * welcome block and into question 1 (BUG-039). The prompt forbids them; this
 * strips any that slip through, so the student never reads
 * «¡Hola, bienvenido al curso! ¿Cuál es la calificación mínima…».
 *
 * Each pattern is anchored at the start and allows a leading «¡»/«¿». Applied
 * repeatedly so a stacked greeting ("¡Hola! Bienvenido. ¿Cuál…") is removed in
 * full.
 */
const GREETING_PREFIXES: RegExp[] = [
  // Leading list numbering / headers: "1.", "1)", "Pregunta 3:".
  /^\s*(?:pregunta|reactivo)\s*\d*\s*[:.)-]\s*/i,
  /^\s*\d+\s*[.)-]\s+/,
  // Greetings and courtesy openers.
  /^\s*[¡!]*\s*(?:hola|holi|buen[oa]s?\s+(?:d[ií]as|tardes|noches)|saludos|qu[eé]\s+tal|bienvenid[oa]s?)\b[^.!?¿]*[.!?¡]*\s*/i,
  /^\s*[¡!]*\s*(?:estimad[oa]s?|querid[oa]s?)\s+(?:alumn[oa]s?|participante|estudiante)[^.!?¿]*[.!?]*\s*/i,
  /^\s*[¡!]*\s*(?:felicidades|felicitaciones|excelente|muy\s+bien|perfecto)\b[^.!?¿]*[.!?¡]*\s*/i,
  // "Bienvenido al curso …" / "En esta lección aprendiste …" lead-ins.
  /^\s*[¡!]*\s*(?:bienvenid[oa]s?\s+al\s+curso|ahora\s+vamos\s+a|a\s+continuaci[oó]n|empecemos|comencemos|veamos)\b[^.!?¿]*[.!?¡]*\s*/i,
  /^\s*(?:claro|por\s+supuesto|aqu[ií]\s+(?:est[aá]|tienes|van))\b[^.!?¿]*[.!?]*\s*/i,
];

function cleanPrompt(raw: string): string {
  let text = (raw || '').trim();
  // Strip surrounding quotes the model sometimes adds.
  text = text.replace(/^["“”']+|["“”']+$/g, '').trim();
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const re of GREETING_PREFIXES) {
      const next = text.replace(re, '').trim();
      // Never strip everything: if the greeting *is* the whole prompt, keep
      // the original so the question is dropped by the validity check below
      // rather than silently becoming empty.
      if (next && next !== text) {
        text = next;
        changed = true;
      }
    }
    if (!changed) break;
  }
  // Re-capitalize when stripping left a lowercase start (e.g. "¿cuál es…").
  if (/^¿?[a-záéíóúñ]/.test(text)) {
    const i = text.startsWith('¿') ? 1 : 0;
    text = text.slice(0, i) + text.charAt(i).toUpperCase() + text.slice(i + 1);
  }
  return text.trim();
}

export interface PracticeQuestion {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
  topic: string;
}

export interface PracticeExam {
  examId: string;
  courseId: string;
  courseTitle: string;
  questions: PracticeQuestion[];
  // Correct answers + explanations are held server-side, keyed by question id.
}

interface StoredAnswer {
  correctOptionId: string;
  explanation: string;
  topic: string;
}

@Injectable()
export class AiPracticeService {
  private readonly logger = new Logger(AiPracticeService.name);
  // In-memory answer key per generated exam (short-lived, per session).
  private readonly answerKeys = new Map<string, Map<string, StoredAnswer>>();

  constructor(
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(CourseModuleEntity)
    private readonly modules: Repository<CourseModuleEntity>,
    @InjectRepository(ModuleBlock)
    private readonly blocks: Repository<ModuleBlock>,
    private readonly settings: SettingsService,
    private readonly policy: AiPolicyService,
    private readonly usage: AiUsageService,
  ) {}

  /** Builds a short practice exam from the course's lesson content. */
  async generate(
    courseId: string,
    userId: string | null,
    count = 6,
  ): Promise<PracticeExam> {
    const policy = await this.policy.get();
    if (!policy.coachEnabled) {
      throw new ServiceUnavailableException(
        'La práctica con IA está desactivada por el administrador.',
      );
    }

    const course = await this.courses.findOne({ where: { id: courseId } });
    if (!course) throw new BadRequestException('Curso no encontrado');

    const mods = await this.modules.find({
      where: { courseId },
      order: { position: 'ASC' },
    });
    const moduleIds = mods.map((m) => m.id);
    const allBlocks = moduleIds.length
      ? await this.blocks.find({ where: moduleIds.map((id) => ({ moduleId: id })) })
      : [];

    // Condense lesson content as study material for the exam generator.
    const material = allBlocks
      .map((b) => {
        const p = b.payload as any;
        if (b.blockType === 'text') return p.body ?? '';
        if (b.blockType === 'callout') return p.body ?? '';
        if (b.blockType === 'reveal_card') return `${p.front}: ${p.back}`;
        if (b.blockType === 'question') return p.prompt ?? '';
        if (b.blockType === 'flashcard_deck')
          return (p.cards || []).map((c: any) => `${c.front}: ${c.back}`).join('. ');
        return '';
      })
      .filter(Boolean)
      .join('\n')
      .slice(0, 8000);

    if (material.length < 60) {
      throw new BadRequestException(
        'Este curso aún no tiene suficiente contenido para generar un examen de práctica.',
      );
    }

    const apiKey = await this.settings.resolve('anthropic_api_key');
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Falta configurar la clave de Anthropic (Claude).',
      );
    }

    const n = Math.max(3, Math.min(10, count));
    const system = [
      'Eres un generador de exámenes de práctica para capacitación en seguridad laboral mexicana (STPS/NOM).',
      `Genera EXACTAMENTE ${n} preguntas de opción múltiple basadas SOLO en el material dado.`,
      'Responde ÚNICAMENTE con un arreglo JSON válido, sin texto adicional ni markdown. Cada elemento:',
      '{"prompt":"<pregunta>","options":[{"id":"a","text":"<opción>"},{"id":"b","text":"<opción>"},{"id":"c","text":"<opción>"},{"id":"d","text":"<opción>"}],"correct":"a","explanation":"<por qué es correcta, 1-2 frases>","topic":"<tema breve>"}',
      'Cada pregunta tiene 3-4 opciones y exactamente una correcta. Español claro de México. No inventes datos fuera del material.',
      'FORMATO DE CADA PREGUNTA (obligatorio):',
      '- "prompt" debe contener ÚNICAMENTE la pregunta de examen.',
      '- PROHIBIDO iniciar con saludos o frases de cortesía como «¡Hola!», «Bienvenido al curso», «Buenos días», «Estimado alumno», «¡Felicidades!» o cualquier texto conversacional.',
      '- PROHIBIDO incluir numeración («1.», «Pregunta 1:»), encabezados o comentarios: solo el enunciado.',
      '- El material de estudio puede contener saludos de bienvenida; NO los copies en las preguntas.',
      this.policy.buildGuardrails(policy),
    ].join('\n');

    let raw: string;
    let tokens = { input: 0, output: 0 };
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
          max_tokens: 4000,
          system,
          messages: [
            { role: 'user', content: `Material de estudio:\n\n${material}` },
          ],
        }),
      });
      if (!res.ok) {
        const t = await res.text();
        this.logger.error(`Claude API ${res.status}: ${t.slice(0, 200)}`);
        throw new ServiceUnavailableException(
          'No se pudo generar el examen de práctica ahora.',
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
      tokens = {
        input: data.usage?.input_tokens ?? 0,
        output: data.usage?.output_tokens ?? 0,
      };
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw err;
      throw new ServiceUnavailableException('No se pudo generar el examen.');
    }

    const parsed = this.parse(raw);
    if (parsed.length === 0) {
      this.logger.error(
        `Practice parse produced 0 questions. Raw head: ${raw.slice(0, 400)}`,
      );
      throw new BadRequestException('La IA no generó preguntas válidas.');
    }

    // Split into a student-safe exam + a server-side answer key.
    const examId = `${courseId}:${userId ?? 'anon'}:${Date.now()}`;
    const key = new Map<string, StoredAnswer>();
    const questions: PracticeQuestion[] = parsed.map((q, i) => {
      const qid = `q${i + 1}`;
      key.set(qid, {
        correctOptionId: q.correct,
        explanation: q.explanation,
        topic: q.topic,
      });
      return {
        id: qid,
        prompt: q.prompt,
        options: q.options.map((o) => ({ id: o.id, text: o.text })),
        topic: q.topic,
      };
    });
    this.answerKeys.set(examId, key);
    // Keep the map from growing unbounded.
    if (this.answerKeys.size > 500) {
      const oldest = this.answerKeys.keys().next().value;
      if (oldest) this.answerKeys.delete(oldest);
    }

    await this.usage.record({
      kind: 'practice',
      userId,
      input: `examen práctica: ${course.titleEs}`,
      summary: `${questions.length} preguntas`,
      courseId,
      inputTokens: tokens.input,
      outputTokens: tokens.output,
    });

    return {
      examId,
      courseId,
      courseTitle: course.titleEs,
      questions,
    };
  }

  /** Grades the student's answers and returns feedback + what to review. */
  grade(
    examId: string,
    answers: Record<string, string>,
  ): {
    score: number;
    total: number;
    passed: boolean;
    results: {
      questionId: string;
      correct: boolean;
      correctOptionId: string;
      explanation: string;
      topic: string;
    }[];
    reviewTopics: string[];
  } {
    const key = this.answerKeys.get(examId);
    if (!key) {
      throw new BadRequestException(
        'Este examen de práctica expiró. Genera uno nuevo.',
      );
    }
    const results = Array.from(key.entries()).map(([qid, ans]) => {
      const chosen = answers[qid];
      const correct = chosen === ans.correctOptionId;
      return {
        questionId: qid,
        correct,
        correctOptionId: ans.correctOptionId,
        explanation: ans.explanation,
        topic: ans.topic,
      };
    });
    const score = results.filter((r) => r.correct).length;
    const total = results.length;
    const reviewTopics = Array.from(
      new Set(results.filter((r) => !r.correct).map((r) => r.topic)),
    );
    // DC-3 courses commonly require 90% — mirror that as the practice bar.
    const passed = total > 0 && score / total >= 0.9;
    return { score, total, passed, results, reviewTopics };
  }

  /**
   * Extracts complete top-level JSON objects from a possibly-truncated array
   * string by tracking brace depth (ignoring braces inside strings). A final
   * incomplete object is dropped.
   */
  private recoverObjects(txt: string): any[] {
    const objs: any[] = [];
    let depth = 0;
    let start = -1;
    let inStr = false;
    let esc = false;
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') {
        if (depth === 0) start = i;
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0 && start >= 0) {
          try {
            objs.push(JSON.parse(txt.slice(start, i + 1)));
          } catch {
            /* skip malformed */
          }
          start = -1;
        }
      }
    }
    return objs;
  }

  /**
   * Deeper AI explanation of a topic the student got wrong, grounded in the
   * course and kept within the safety scope by the policy guardrails.
   */
  async explainTopic(
    courseId: string,
    topic: string,
    userId: string | null,
  ): Promise<{ explanation: string }> {
    const policy = await this.policy.get();
    if (!policy.coachEnabled) {
      return {
        explanation:
          'El repaso con IA está desactivado por el administrador. Consulta la lección o a tu capacitador.',
      };
    }
    const clean = (topic || '').trim().slice(0, 120);
    if (!clean) throw new BadRequestException('Tema vacío');

    const course = await this.courses.findOne({ where: { id: courseId } });
    const apiKey = await this.settings.resolve('anthropic_api_key');
    if (!apiKey) {
      return {
        explanation:
          'Repasa este tema en la lección correspondiente del curso. El repaso con IA no está disponible ahora.',
      };
    }

    const system = [
      'Eres un tutor de seguridad laboral mexicana (STPS/NOM). Un estudiante falló una pregunta sobre un tema y quiere entenderlo mejor.',
      'Explica el tema de forma clara y breve (máx 4 frases), con un ejemplo práctico del centro de trabajo.',
      'Español de México. No inventes datos. Responde solo el texto, sin encabezados.',
      course?.aiRules?.trim()
        ? `Reglas del curso: ${course.aiRules.trim()}`
        : '',
      this.policy.buildGuardrails(policy),
    ].join('\n');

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
          max_tokens: 400,
          system,
          messages: [
            {
              role: 'user',
              content: `Curso: ${course?.titleEs ?? ''}. Explícame mejor el tema: "${clean}".`,
            },
          ],
        }),
      });
      if (!res.ok) {
        return {
          explanation:
            'No se pudo generar el repaso ahora. Intenta de nuevo o revisa la lección.',
        };
      }
      const data = (await res.json()) as {
        content?: Array<{ type: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text =
        (data.content || [])
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('')
          .trim() || 'Revisa este tema en la lección del curso.';
      await this.usage.record({
        kind: 'practice_review',
        userId,
        input: `repaso: ${clean}`,
        summary: text.slice(0, 80),
        courseId,
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      });
      return { explanation: text.slice(0, 600) };
    } catch {
      return {
        explanation:
          'No se pudo generar el repaso ahora. Revisa la lección del curso.',
      };
    }
  }

  private parse(raw: string): Array<{
    prompt: string;
    options: { id: string; text: string }[];
    correct: string;
    explanation: string;
    topic: string;
  }> {
    let txt = raw;
    const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) txt = fence[1].trim();
    if (!txt.startsWith('[')) {
      const s = txt.indexOf('[');
      const e = txt.lastIndexOf(']');
      if (s >= 0 && e > s) txt = txt.slice(s, e + 1);
    }
    let arr: any[];
    try {
      const p = JSON.parse(txt);
      arr = Array.isArray(p) ? p : [];
    } catch {
      // The response may be truncated (array never closed). Recover whole
      // top-level objects by scanning balanced braces.
      arr = this.recoverObjects(txt);
    }
    if (!Array.isArray(arr) || arr.length === 0) return [];
    const out: any[] = [];
    for (const item of arr as any[]) {
      const prompt =
        typeof item?.prompt === 'string' ? cleanPrompt(item.prompt) : '';
      // Normalize option ids to a,b,c,d regardless of what the model sent, so
      // the "correct" reference always resolves.
      const options = Array.isArray(item?.options)
        ? item.options
            .map((o: any, i: number) => ({
              id: String.fromCharCode(97 + i),
              origId: String(o?.id ?? '').trim(),
              text: typeof o?.text === 'string' ? o.text.trim() : '',
            }))
            .filter((o: any) => o.text)
        : [];
      const explanation =
        typeof item?.explanation === 'string' ? item.explanation.trim() : '';
      const topic =
        typeof item?.topic === 'string' ? item.topic.trim() : 'General';

      // Resolve the correct answer flexibly: by normalized id, original id,
      // option text, numeric index, or a per-option correct:true flag.
      let correct = '';
      const rawCorrect = String(item?.correct ?? '').trim();
      const byNorm = options.find((o: any) => o.id === rawCorrect.toLowerCase());
      const byOrig = options.find(
        (o: any) => o.origId && o.origId === rawCorrect,
      );
      const byText = options.find(
        (o: any) => o.text.toLowerCase() === rawCorrect.toLowerCase(),
      );
      const byFlag = Array.isArray(item?.options)
        ? options.find(
            (_: any, i: number) => item.options[i]?.correct === true,
          )
        : undefined;
      const asIndex = Number(rawCorrect);
      const byIndex =
        Number.isInteger(asIndex) && options[asIndex] ? options[asIndex] : undefined;
      correct =
        (byNorm || byOrig || byText || byFlag || byIndex)?.id ?? '';

      const cleanOptions = options.map((o: any) => ({ id: o.id, text: o.text }));
      if (prompt && cleanOptions.length >= 2 && correct) {
        out.push({ prompt, options: cleanOptions, correct, explanation, topic });
      }
    }
    return out;
  }
}
