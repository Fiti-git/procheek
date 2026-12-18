import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SettingsService } from '../settings/settings.service';
import { AiPolicyService } from '../ai-policy/ai-policy.service';
import { AiUsageService } from '../ai-policy/ai-usage.service';
import { Enrollment } from '../enrollments/enrollment.entity';
import { Course } from '../courses/course.entity';
import { LearnerStats } from '../gamification/learner-stats.entity';
import { latestEnrollmentPerCourse } from '../../common/latest-enrollments';

const MODEL_ID = 'claude-haiku-5-5';

// Same reasoning as the study-plan intro (BUG-026): the nudge is derived
// entirely from the student's progress facts, so regenerating it on every
// dashboard load spent budget on an identical message.
const NUDGE_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12h
const NUDGE_CACHE_MAX_ENTRIES = 2000;

export interface Nudge {
  headline: string;
  body: string;
  cta: { label: string; courseId: string } | null;
  tone: 'celebrate' | 'encourage' | 'welcome';
}

@Injectable()
export class AiNudgeService {
  private readonly logger = new Logger(AiNudgeService.name);
  // userId -> { fingerprint of the progress facts, generated nudge, expiry }.
  private readonly cache = new Map<
    string,
    { fingerprint: string; nudge: Nudge; expiresAt: number }
  >();

  constructor(
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(LearnerStats)
    private readonly stats: Repository<LearnerStats>,
    private readonly settings: SettingsService,
    private readonly policy: AiPolicyService,
    private readonly usage: AiUsageService,
  ) {}

  /**
   * Builds a short, personalized motivational nudge for the student's
   * dashboard, based on their real progress + streak. Falls back to a
   * sensible non-AI message if no key / AI disabled, so it always shows.
   */
  async forUser(userId: string): Promise<Nudge> {
    // One row per course. Without this a stale 0% row for a course the learner
    // already finished wins the "most actionable" pick, so the banner invited
    // them to start NOM-009 while the course card said "Completado" (BUG-033).
    const enrs = latestEnrollmentPerCourse(
      await this.enrollments.find({ where: { userId } }),
    );
    const stat = await this.stats.findOne({ where: { userId } });

    const isDone = (e: Enrollment) =>
      e.status === 'completed' || (e.progressPct ?? 0) >= 100;

    // Pick the most actionable course: the one furthest along but not done.
    const active = enrs
      .filter((e) => !isDone(e))
      .map((e) => ({ e, pct: e.progressPct ?? 0 }))
      .sort((a, b) => b.pct - a.pct)[0];

    const finished = enrs.filter(isDone).length;
    const streak = stat?.streakDays ?? 0;

    let courseTitle = '';
    let courseId: string | null = null;
    if (active) {
      const course = await this.courses.findOne({
        where: { id: active.e.courseId },
      });
      courseTitle = course?.titleEs ?? '';
      courseId = active.e.courseId;
    }

    const facts = {
      enrolledCount: enrs.length,
      finishedCount: finished,
      activeCourse: courseTitle,
      activeProgress: active ? Math.round(active.pct) : null,
      streakDays: streak,
    };

    const tone: Nudge['tone'] = !enrs.length
      ? 'welcome'
      : active && active.pct >= 60
      ? 'celebrate'
      : 'encourage';

    // Serve the cached nudge while the student's progress is unchanged, so a
    // dashboard refresh doesn't cost another generation (BUG-026).
    const fingerprint = JSON.stringify({ facts, tone, courseId });
    const cached = userId ? this.cache.get(userId) : undefined;
    if (cached && cached.fingerprint === fingerprint && cached.expiresAt > Date.now()) {
      return cached.nudge;
    }

    // Try AI for a warm, personal message; fall back to a template.
    const policy = await this.policy.get();
    const apiKey = policy.coachEnabled
      ? await this.settings.resolve('anthropic_api_key')
      : null;

    if (apiKey) {
      try {
        const aiText = await this.generate(apiKey, facts, policy);
        if (aiText) {
          await this.usage.record({
            kind: 'nudge',
            userId,
            input: 'dashboard nudge',
            summary: aiText.headline.slice(0, 80),
            courseId,
            inputTokens: aiText.inputTokens,
            outputTokens: aiText.outputTokens,
          });
          return this.remember(userId, fingerprint, {
            headline: aiText.headline,
            body: aiText.body,
            cta: courseId ? { label: 'Continuar', courseId } : null,
            tone,
          });
        }
      } catch (e) {
        this.logger.warn(`Nudge AI failed, using fallback: ${(e as Error).message}`);
      }
    }

    // Cache the fallback too: with the AI off or failing there is nothing to
    // gain from recomputing a deterministic template on every request.
    return this.remember(
      userId,
      fingerprint,
      this.fallback(facts, courseId, tone),
    );
  }

  /** Stores the nudge for this user + progress state and returns it. */
  private remember(userId: string, fingerprint: string, nudge: Nudge): Nudge {
    if (!userId) return nudge;
    this.cache.set(userId, {
      fingerprint,
      nudge,
      expiresAt: Date.now() + NUDGE_CACHE_TTL_MS,
    });
    if (this.cache.size > NUDGE_CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    return nudge;
  }

  private fallback(
    f: any,
    courseId: string | null,
    tone: Nudge['tone'],
  ): Nudge {
    if (!f.enrolledCount) {
      return {
        headline: '¡Bienvenido a PROCHECK!',
        body: 'Explora el catálogo y comienza tu primer curso de certificación STPS.',
        cta: null,
        tone: 'welcome',
      };
    }
    if (f.activeProgress !== null && f.activeProgress >= 60) {
      return {
        headline: `¡Ya casi terminas ${f.activeCourse}!`,
        body: `Vas al ${f.activeProgress}%. Un empujón más y obtienes tu certificado DC-3.`,
        cta: courseId ? { label: 'Continuar', courseId } : null,
        tone,
      };
    }
    const streakLine =
      f.streakDays > 1 ? ` Llevas ${f.streakDays} días de racha, ¡no la pierdas!` : '';
    return {
      headline: 'Sigue avanzando en tu capacitación',
      body: `Continúa con ${f.activeCourse || 'tu curso'} para mantener tu cumplimiento al día.${streakLine}`,
      cta: courseId ? { label: 'Continuar', courseId } : null,
      tone,
    };
  }

  private async generate(
    apiKey: string,
    facts: any,
    policy: any,
  ): Promise<{
    headline: string;
    body: string;
    inputTokens: number;
    outputTokens: number;
  } | null> {
    const system = [
      'Eres el asistente motivacional de PROCHECK, una plataforma mexicana de capacitación en seguridad laboral (STPS/DC-3).',
      'Escribe un mensaje breve y cálido para animar al estudiante a seguir con su capacitación, basado en sus datos reales.',
      'Responde ÚNICAMENTE con JSON válido: {"headline":"<máx 8 palabras>","body":"<1-2 frases, máx 30 palabras>"}',
      'Español de México, tono positivo y profesional. No inventes datos. No uses emojis excesivos (máximo uno).',
      this.policy.buildGuardrails(policy),
    ].join('\n');

    const userMsg = `Datos del estudiante: ${JSON.stringify(facts)}`;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL_ID,
        max_tokens: 200,
        system,
        messages: [{ role: 'user', content: userMsg }],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    let txt = (data.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('')
      .trim();
    const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) txt = fence[1].trim();
    const start = txt.indexOf('{');
    const end = txt.lastIndexOf('}');
    if (start >= 0 && end > start) txt = txt.slice(start, end + 1);
    try {
      const parsed = JSON.parse(txt) as { headline?: string; body?: string };
      const headline = (parsed.headline || '').trim();
      const body = (parsed.body || '').trim();
      if (!headline || !body) return null;
      return {
        headline: headline.slice(0, 80),
        body: body.slice(0, 220),
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      };
    } catch {
      return null;
    }
  }
}
