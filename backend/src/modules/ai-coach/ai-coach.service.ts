import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { AiCoachMessage } from './ai-coach-message.entity';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { Course } from '../courses/course.entity';
import { ModuleBlock } from '../courses/module-block.entity';
import { SettingsService } from '../settings/settings.service';
import { AiPolicyService } from '../ai-policy/ai-policy.service';
import { AiUsageService } from '../ai-policy/ai-usage.service';

const DAILY_MESSAGE_LIMIT = 50;
const MAX_HISTORY_TURNS = 10;
const MODEL_ID = 'claude-haiku-5-5';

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
      await this.usage.record('coach_blocked', userId, text, 'coach disabled');
      throw new BadRequestException(
        'El Coach IA está desactivado por el administrador.',
      );
    }

    // Daily rate limit per user — admin-configurable — keeps the bill bounded.
    const used = await this.usage.coachCountToday(userId);
    if (used >= policy.coachDailyLimit) {
      await this.usage.record('coach_blocked', userId, text, 'daily limit');
      throw new BadRequestException(
        'Has alcanzado tu límite diario de preguntas al Coach IA. Intenta de nuevo mañana.',
      );
    }

    const module = await this.modules.findOne({ where: { id: moduleId } });
    if (!module) throw new BadRequestException('Módulo no encontrado');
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
      `- Si el alumno dice algo fuera del tema de seguridad laboral, redirige con amabilidad al curso.`,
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
        throw new BadRequestException('El Coach IA no está disponible ahora.');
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
      this.logger.error(`Coach send failed: ${(err as Error).message}`);
      throw new BadRequestException('El Coach IA no está disponible ahora.');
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
