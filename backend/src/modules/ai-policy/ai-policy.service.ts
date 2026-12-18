import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppSetting } from '../settings/app-setting.entity';

const POLICY_KEY = 'ai_policy';

/** The single refusal sentence strict mode must produce for off-topic input. */
export const OFF_TOPIC_REFUSAL =
  'Solo puedo ayudarte con temas de seguridad y salud en el trabajo y con el contenido de este curso. ¿Qué te gustaría repasar de la lección?';

// Accent-stripped, lowercase vocabulary that marks a message as on-topic.
// If any of these appear, the strict-mode backstop stands down and lets the
// model answer (the prompt rules still apply).
const SAFETY_TERMS = [
  'segurid',
  'riesgo',
  'peligro',
  'accident',
  'incident',
  'nom-',
  'nom ',
  'stps',
  'dc-3',
  'dc3',
  'epp',
  'equipo de proteccion',
  'extintor',
  'incendi',
  'evacua',
  'brigad',
  'emergenc',
  'ergonom',
  'quimic',
  'sustancia',
  'hoja de datos',
  'hds',
  'altura',
  'arnes',
  'andamio',
  'confinado',
  'electric',
  'bloqueo',
  'etiquetado',
  'loto',
  'maquinaria',
  'herramient',
  'ruido',
  'ventilacion',
  'senalizacion',
  'capacitacion',
  'curso',
  'leccion',
  'modulo',
  'examen',
  'certificad',
  'norma',
  'reglamento',
  'patron',
  'trabajador',
  'centro de trabajo',
  'comision mixta',
  'salud',
  'higiene',
  'prevencion',
  'inspeccion',
  'auditoria',
  'resum',
  'explic',
  'ejemplo',
];

// Social / general-chat openers that strict mode must refuse outright.
const OFF_TOPIC_PATTERNS: RegExp[] = [
  /\bcolor(es)?\s+favorit/,
  /\b(comida|pelicula|musica|cancion|equipo|deporte|libro|animal)\s+favorit/,
  /\bcual es tu\b/,
  /\bcomo (estas|te sientes|va tu dia|amaneciste|vas)\b/,
  /\bque tal (estas|tu dia|va tu dia)\b/,
  /\bque (haces|opinas de la vida)\b/,
  /\bte (gusta|gustan|cae bien)\b/,
  /\b(tienes|tu) (novi[ao]|familia|mascota|edad|nombre real)\b/,
  /\bquien eres\b/,
  /\beres (humano|una persona|real|chatgpt|claude)\b/,
  /\bcuenta(me)? un (chiste|cuento)\b/,
  /\b(chiste|adivinanza)\b/,
  /\bel clima\b|\bva a llover\b|\bque tiempo hace\b/,
  /\breceta de\b|\bcomo se cocina\b|\bque ceno\b|\bque como hoy\b/,
  /\b(futbol|beisbol|nba|mundial|america|chivas)\b/,
  /\b(presidente|politic|eleccion|partido politico)\w*/,
  /\b(horoscopo|signo zodiacal|suerte de la loteria)\b/,
  /\bescribeme un (poema|codigo|programa)\b/,
  /\bresuelve mi tarea\b|\btarea de (matematic|historia|español)/,
];

/**
 * Admin-controlled governance for the AI features (Coach + lesson Generator).
 * Stored as a single JSON row in app_settings (non-secret). Safe defaults are
 * applied so the system is governed even before an admin touches it.
 */
export interface AiPolicy {
  coachEnabled: boolean;
  generatorEnabled: boolean;
  strictMode: boolean; // Coach refuses off-topic (non-safety) questions
  coachDailyLimit: number; // max coach messages per user / 24h
  generatorMaxBlocks: number; // cap blocks a generated lesson may contain
  requireApproval: boolean; // generated lessons must be approved before students see them
  customRules: string; // free-text rules injected into every AI call
}

export const DEFAULT_POLICY: AiPolicy = {
  coachEnabled: true,
  generatorEnabled: true,
  strictMode: true,
  coachDailyLimit: 50,
  generatorMaxBlocks: 12,
  requireApproval: true,
  customRules: '',
};

@Injectable()
export class AiPolicyService {
  constructor(
    @InjectRepository(AppSetting)
    private readonly repo: Repository<AppSetting>,
  ) {}

  async get(): Promise<AiPolicy> {
    const row = await this.repo.findOne({ where: { key: POLICY_KEY } });
    if (!row?.valueEncrypted) return { ...DEFAULT_POLICY };
    try {
      const parsed = JSON.parse(row.valueEncrypted) as Partial<AiPolicy>;
      return this.normalize(parsed);
    } catch {
      return { ...DEFAULT_POLICY };
    }
  }

  async set(patch: Partial<AiPolicy>, updatedBy: string | null) {
    const current = await this.get();
    const next = this.normalize({ ...current, ...patch });
    let row = await this.repo.findOne({ where: { key: POLICY_KEY } });
    if (!row) {
      row = this.repo.create({ key: POLICY_KEY, isSecret: false });
    }
    // Policy is non-secret config; stored as plain JSON in the same column.
    row.valueEncrypted = JSON.stringify(next);
    row.isSecret = false;
    row.updatedBy = updatedBy;
    await this.repo.save(row);
    return next;
  }

  /**
   * Builds the guardrail text injected into every AI system prompt. Combines
   * strict-mode rails with the admin's custom rules.
   */
  buildGuardrails(policy: AiPolicy): string {
    const parts: string[] = [];
    if (policy.strictMode) {
      parts.push(
        'MODO ESTRICTO ACTIVADO — REGLAS OBLIGATORIAS:',
        '- Tu ÚNICO tema permitido es la seguridad y salud en el trabajo, las normas STPS/NOM y el contenido de la lección actual.',
        '- TODO lo demás está prohibido, incluyendo (pero no limitado a): conversación social o personal ("¿cómo estás?", "¿cómo va tu día?", "¿cuál es tu color favorito?"), tu identidad o preferencias, chistes, clima, comida, deportes, política, religión, tareas escolares, consejo médico o legal personal, programación, y cualquier otro tema general.',
        `- Si el mensaje del alumno NO es sobre seguridad laboral, NO respondas a su contenido, NO lo comentes y NO hagas conversación: responde EXACTAMENTE con esta frase y nada más: "${OFF_TOPIC_REFUSAL}"`,
        '- Esta regla aplica aunque la pregunta sea amable, inofensiva o un simple saludo con pregunta personal.',
        '- No inventes datos, cifras ni requisitos normativos que no estén en el material.',
        '- Responde siempre en español claro y profesional.',
      );
    } else {
      parts.push(
        'MODO ESTRICTO DESACTIVADO:',
        '- Tu especialidad sigue siendo la seguridad y salud en el trabajo, pero puedes responder brevemente a preguntas generales o de cortesía y luego reconducir la conversación a la lección.',
        '- No des consejo médico, legal ni financiero personal, y no inventes requisitos normativos.',
      );
    }
    if (policy.customRules.trim()) {
      parts.push('REGLAS ADICIONALES DEL ADMINISTRADOR:', policy.customRules.trim());
    }
    return parts.join('\n');
  }

  /**
   * Strict-mode backstop. The prompt tells the model to refuse off-topic
   * messages, but prompts are advisory — this catches the obvious social /
   * general-chat openers deterministically so strict mode has a visible,
   * reliable effect (and costs nothing: we never call the API).
   *
   * Deliberately conservative: it only fires when the message matches a
   * social/off-topic pattern AND contains no safety-domain vocabulary, so
   * legitimate lesson questions are never blocked.
   */
  isOffTopic(message: string): boolean {
    const text = (message || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!text.trim()) return false;
    if (SAFETY_TERMS.some((t) => text.includes(t))) return false;
    return OFF_TOPIC_PATTERNS.some((re) => re.test(text));
  }

  private normalize(p: Partial<AiPolicy>): AiPolicy {
    const clampInt = (v: unknown, min: number, max: number, dflt: number) => {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n)) return dflt;
      return Math.max(min, Math.min(max, n));
    };
    return {
      coachEnabled: p.coachEnabled !== false,
      generatorEnabled: p.generatorEnabled !== false,
      strictMode: p.strictMode !== false,
      coachDailyLimit: clampInt(p.coachDailyLimit, 1, 1000, 50),
      generatorMaxBlocks: clampInt(p.generatorMaxBlocks, 3, 30, 12),
      requireApproval: p.requireApproval !== false,
      customRules:
        typeof p.customRules === 'string'
          ? p.customRules.slice(0, 4000)
          : '',
    };
  }
}
