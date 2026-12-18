import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { AiCoachMessage } from './ai-coach-message.entity';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { Course } from '../courses/course.entity';
import { ModuleBlock } from '../courses/module-block.entity';
import { SettingsService } from '../settings/settings.service';
import {
  AiPolicyService,
  OFF_TOPIC_REFUSAL,
} from '../ai-policy/ai-policy.service';
import { AiUsageService } from '../ai-policy/ai-usage.service';

const MAX_HISTORY_TURNS = 10;
const MODEL_ID = 'claude-haiku-5-5';

// User-facing copy, shared by the availability probe and the send() guards so
// the student always reads the same clear Spanish explanation.
const COACH_DISABLED_MESSAGE =
  'El Coach IA está desactivado por el administrador. Consulta el contenido de la lección o pregunta a tu capacitador.';
const dailyLimitMessage = (limit: number) =>
  `Alcanzaste tu límite diario de ${limit} preguntas al Coach IA. Podrás volver a preguntar mañana.`;

interface ChatInput {
  userId: string;
  moduleId: string;
  message: string;
}

@Injectable()
export class AiCoachService {
  private readonly logger = new Logger(AiCoachService.name);

  constructor(
    @InjectRepository(AiCoachMessage)
    private readonly messages: Repository<AiCoachMessage>,
    @InjectRepository(CourseModuleEntity)
    private readonly modules: Repository<CourseModuleEntity>,
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(ModuleBlock)
    private readonly blocks: Repository<ModuleBlock>,
    private readonly config: ConfigService,
    private readonly settings: SettingsService,
    private readonly policy: AiPolicyService,
    private readonly usage: AiUsageService,
  ) {}

  /**
   * Whether this student may use the Coach right now, and why not if they
   * can't. The lesson UI uses this to hide/disable the Coach entirely instead
   * of letting the student hit a server error on their first message
   * (BUG-008 / BUG-009). The same checks run again in `send()`, so this is a
   * UX hint, never the enforcement point.
   */
  async availability(userId: string): Promise<{
    available: boolean;
    reason: 'disabled' | 'daily_limit' | null;
    message: string | null;
    dailyLimit: number;
    used: number;
  }> {
    const policy = await this.policy.get();
    if (!policy.coachEnabled) {
      return {
        available: false,
        reason: 'disabled',
        message: COACH_DISABLED_MESSAGE,
        dailyLimit: policy.coachDailyLimit,
        used: 0,
      };
    }
    const used = await this.usage.coachCountToday(userId);
    if (used >= policy.coachDailyLimit) {
      return {
        available: false,
        reason: 'daily_limit',
        message: dailyLimitMessage(policy.coachDailyLimit),
        dailyLimit: policy.coachDailyLimit,
        used,
      };
    }
    return {
      available: true,
      reason: null,
      message: null,
      dailyLimit: policy.coachDailyLimit,
      used,
    };
  }

  async history(userId: string, moduleId: string) {
    const rows = await this.messages.find({
      where: { userId, moduleId },
      order: { createdAt: 'ASC' },
      take: 100,
    });
    return rows
      .filter((r) => r.role !== 'system')
      .map((r) => ({
        id: r.id,
        role: r.role,
        content: r.content,
        createdAt: r.createdAt,
      }));
  }

  async send({ userId, moduleId, message }: ChatInput) {
    const text = (message || '').trim();
    if (!text) throw new BadRequestException('Mensaje vacío');
    if (text.length > 1000)
      throw new BadRequestException('Mensaje demasiado largo (máx. 1000)');

    // Admin governance: the Coach can be turned off and rate-limited.
    const policy = await this.policy.get();
    if (!policy.coachEnabled) {
      await this.usage.record({
        kind: 'coach_blocked',
        userId,
        input: text,
        summary: 'coach disabled',
      });
      // 403, not 400: the request is well-formed, the feature is turned off.
      throw new ForbiddenException(COACH_DISABLED_MESSAGE);
    }

    // Daily rate limit per user — admin-configurable — keeps the bill bounded.
    const used = await this.usage.coachCountToday(userId);
    if (used >= policy.coachDailyLimit) {
      await this.usage.record({
        kind: 'coach_blocked',
        userId,
        input: text,
        summary: 'daily limit',
      });
      // 429 is the honest status for a rate limit.
      throw new HttpException(
        dailyLimitMessage(policy.coachDailyLimit),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const module = await this.modules.findOne({ where: { id: moduleId } });
    if (!module) throw new BadRequestException('Módulo no encontrado');

    // Strict mode: refuse clearly off-topic / social messages here, before we
    // spend a single token. The prompt rules are advisory; this is the part
    // that makes the admin toggle actually observable (BUG-010).
    if (policy.strictMode && this.policy.isOffTopic(text)) {
      await this.usage.record({
        kind: 'coach_blocked',
        userId,
        input: text,
        summary: 'strict mode: off-topic',
        courseId: module.courseId,
      });
      await this.persist(userId, moduleId, module.courseId, 'user', text, null);
      await this.persist(
        userId,
        moduleId,
        module.courseId,
        'assistant',
        OFF_TOPIC_REFUSAL,
        null,
      );
      return { reply: OFF_TOPIC_REFUSAL, offTopic: true };
    }

    const course = await this.courses.findOne({
      where: { id: module.courseId },
    });
    const blocks = await this.blocks.find({
      where: { moduleId },
      order: { position: 'ASC' },
    });

    // Build the lesson context the assistant must stay grounded in.
    const lessonText = blocks
      .map((b) => {
        const payload = b.payload as any;
        if (b.blockType === 'text')
          return `[Texto] ${payload.body ?? ''}`;
        if (b.blockType === 'reveal_card')
          return `[Tarjeta] ${payload.front ?? ''} → ${payload.back ?? ''}`;
        if (b.blockType === 'hotspot')
          return `[Diagrama] regiones: ${(payload.regions || [])
            .map((r: any) => `${r.label}: ${r.info}`)
            .join('; ')}`;
        if (b.blockType === 'question')
          return `[Pregunta] ${payload.prompt ?? ''}`;
        if (b.blockType === 'callout') return `[Nota] ${payload.body ?? ''}`;
        return '';
      })
      .filter(Boolean)
      .join('\n');

    const systemPrompt = [
      `Eres el Coach IA de PROCHECK, una plataforma mexicana de capacitación en seguridad laboral (STPS/DC-3).`,
      `Estás ayudando a un alumno con la lección actual.`,
      ``,
      `CURSO: ${course?.titleEs ?? ''} (código: ${course?.code ?? ''})`,
      `LECCIÓN: ${module.titleEs}`,
      ``,
      `CONTENIDO DE LA LECCIÓN:`,
      lessonText || '(sin contenido)',
      ``,
      `REGLAS:`,
      `- Responde SIEMPRE en español mexicano, tono formal pero cálido.`,
      `- Basa tus respuestas en el contenido de la lección. Si algo no está cubierto, dilo claramente y sugiere consultar al capacitador.`,
      `- Sé breve: máximo 3-4 oraciones por respuesta.`,
      `- Si el alumno pregunta por la respuesta de un examen, NO se la des. Explica el concepto para que pueda razonarla.`,
      ``,
      this.policy.buildGuardrails(policy),
      course?.aiRules?.trim()
        ? `\nREGLAS ESPECÍFICAS DE ESTE CURSO:\n${course.aiRules.trim()}`
        : '',
    ].join('\n');

    const prior = await this.messages.find({
      where: { userId, moduleId },
      order: { createdAt: 'DESC' },
      take: MAX_HISTORY_TURNS * 2,
    });
    const historyMessages = prior
      .reverse()
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role, content: m.content }));

    // Resolve the key from the admin settings store (DB) first, then .env.
    const apiKey = await this.settings.resolve('anthropic_api_key');
    if (!apiKey) {
      this.logger.warn('No Anthropic key configured — returning fallback');
      const fallback =
        'El Coach IA está en configuración. Por favor intenta de nuevo en unos minutos o consulta con tu capacitador.';
      await this.persist(userId, moduleId, module.courseId, 'user', text, null);
      await this.persist(
        userId,
        moduleId,
        module.courseId,
        'assistant',
        fallback,
        null,
      );
      return { reply: fallback, fallback: true };
    }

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
          max_tokens: 500,
          system: systemPrompt,
          messages: [
            ...historyMessages,
            { role: 'user', content: text },
          ],
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        this.logger.error(`Claude API ${res.status}: ${body.slice(0, 300)}`);
        throw new ServiceUnavailableException(
          'El Coach IA no está disponible en este momento. Intenta de nuevo en unos minutos.',
        );
      }

      const data = (await res.json()) as {
        content?: Array<{ type: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const reply =
        (data.content || [])
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('\n')
          .trim() || '(sin respuesta)';

      await this.persist(userId, moduleId, module.courseId, 'user', text, null);
      await this.persist(
        userId,
        moduleId,
        module.courseId,
        'assistant',
        reply,
        data.usage ?? null,
      );
      await this.usage.record({
        kind: 'coach',
        userId,
        input: text,
        summary: reply.slice(0, 120),
        courseId: module.courseId,
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      });

      return { reply };
    } catch (err) {
      // Don't flatten our own governance errors (disabled / limit / refusal)
      // into a generic failure — the student must see the real reason.
      if (err instanceof HttpException) throw err;
      this.logger.error(`Coach send failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException(
        'El Coach IA no está disponible en este momento. Intenta de nuevo en unos minutos.',
      );
    }
  }

  private persist(
    userId: string,
    moduleId: string,
    courseId: string,
    role: 'user' | 'assistant' | 'system',
    content: string,
    usage: Record<string, unknown> | null,
  ) {
    const row = this.messages.create({
      userId,
      moduleId,
      courseId,
      role,
      content,
      usage,
    });
    return this.messages.save(row);
  }
}
