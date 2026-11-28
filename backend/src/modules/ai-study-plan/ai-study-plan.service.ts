import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { SettingsService } from '../settings/settings.service';
import { AiPolicyService } from '../ai-policy/ai-policy.service';
import { AiUsageService } from '../ai-policy/ai-usage.service';
import { Enrollment } from '../enrollments/enrollment.entity';
import { Course } from '../courses/course.entity';
import { CourseModule as CourseModuleEntity } from '../courses/course-module.entity';
import { ModuleCompletion } from '../enrollments/module-completion.entity';

const MODEL_ID = 'claude-haiku-5-5';

export type StepKind =
  | 'lesson'
  | 'practice'
  | 'exam'
  | 'certificate'
  | 'enroll';

export interface StudyStep {
  kind: StepKind;
  title: string;
  detail: string;
  courseId: string | null;
  moduleId: string | null;
  done: boolean;
  current: boolean;
}

export interface StudyPlan {
  intro: string; // short AI (or fallback) motivational framing
  totalSteps: number;
  completedSteps: number;
  steps: StudyStep[];
}

@Injectable()
export class AiStudyPlanService {
  private readonly logger = new Logger(AiStudyPlanService.name);

  constructor(
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(CourseModuleEntity)
    private readonly modules: Repository<CourseModuleEntity>,
    @InjectRepository(ModuleCompletion)
    private readonly completions: Repository<ModuleCompletion>,
    private readonly settings: SettingsService,
    private readonly policy: AiPolicyService,
    private readonly usage: AiUsageService,
  ) {}

  /**
   * How close the student is to each certificate: remaining lessons per
   * in-progress course + an overall "closest" summary for the countdown.
   */
  async certificateProgress(userId: string) {
    const enrs = await this.enrollments.find({ where: { userId } });
    const items: {
      courseId: string;
      courseCode: string;
      courseTitle: string;
      totalLessons: number;
      doneLessons: number;
      remainingLessons: number;
      pct: number;
      earned: boolean;
    }[] = [];

    for (const e of enrs) {
      const course = await this.courses.findOne({ where: { id: e.courseId } });
      if (!course) continue;
      const mods = await this.modules.find({
        where: { courseId: e.courseId },
        order: { position: 'ASC' },
      });
      if (mods.length === 0) continue;
      const lessonMods = mods.slice(0, Math.max(0, mods.length - 1)); // last = exam
      const comp = await this.completions.find({
        where: { enrollmentId: e.id, moduleId: In(lessonMods.map((m) => m.id)) },
      });
      const done = new Set(comp.map((c) => c.moduleId));
      const earned = (e.progressPct ?? 0) >= 100;
      const doneLessons = earned ? lessonMods.length : done.size;
      const total = lessonMods.length || 1;
      items.push({
        courseId: e.courseId,
        courseCode: course.code ?? '',
        courseTitle: course.titleEs,
        totalLessons: lessonMods.length,
        doneLessons,
        remainingLessons: Math.max(0, lessonMods.length - doneLessons),
        pct: Math.round((doneLessons / total) * 100),
        earned,
      });
    }

    // The closest-to-done, not-yet-earned course drives the headline countdown.
    const inProgress = items
      .filter((i) => !i.earned)
      .sort((a, b) => b.pct - a.pct);
    const closest = inProgress[0] ?? null;

    return {
      earnedCount: items.filter((i) => i.earned).length,
      closest,
      items,
    };
  }

  async forUser(userId: string): Promise<StudyPlan> {
    const enrs = await this.enrollments.find({ where: { userId } });

    if (enrs.length === 0) {
      return {
        intro:
          'Aún no tienes cursos. Explora el catálogo y comienza tu primera certificación STPS.',
        totalSteps: 1,
        completedSteps: 0,
        steps: [
          {
            kind: 'enroll',
            title: 'Inscríbete en tu primer curso',
            detail: 'Elige un curso del catálogo para empezar.',
            courseId: null,
            moduleId: null,
            done: false,
            current: true,
          },
        ],
      };
    }

    // Order courses: in-progress (closest to done first), then not started,
    // then finished — so the plan leads with what to finish next.
    const ranked = enrs
      .map((e) => ({ e, pct: e.progressPct ?? 0 }))
      .sort((a, b) => {
        const aDone = a.pct >= 100 ? 1 : 0;
        const bDone = b.pct >= 100 ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone; // unfinished first
        return b.pct - a.pct; // more progress first
      });

    const steps: StudyStep[] = [];
    let firstCurrentSet = false;

    for (const { e, pct } of ranked) {
      const course = await this.courses.findOne({ where: { id: e.courseId } });
      if (!course) continue;
      const mods = await this.modules.find({
        where: { courseId: e.courseId },
        order: { position: 'ASC' },
      });
      if (mods.length === 0) continue;

      const comp = await this.completions.find({
        where: { enrollmentId: e.id, moduleId: In(mods.map((m) => m.id)) },
      });
      const doneModuleIds = new Set(comp.map((c) => c.moduleId));
      const courseDone = pct >= 100;

      // The exam is the last module by convention.
      const examModule = mods[mods.length - 1];
      const lessonModules = mods.slice(0, Math.max(0, mods.length - 1));

      // One lesson step per non-exam module.
      lessonModules.forEach((m) => {
        const done = doneModuleIds.has(m.id) || courseDone;
        const current = !done && !firstCurrentSet;
        if (current) firstCurrentSet = true;
        steps.push({
          kind: 'lesson',
          title: `${course.code || course.titleEs}: ${m.titleEs}`,
          detail: done
            ? 'Lección completada.'
            : 'Lección interactiva por completar.',
          courseId: e.courseId,
          moduleId: m.id,
          done,
          current,
        });
      });

      // Practice exam step (recommended before the real exam).
      const lessonsAllDone =
        lessonModules.every((m) => doneModuleIds.has(m.id)) || courseDone;
      {
        const current = lessonsAllDone && !courseDone && !firstCurrentSet;
        if (current) firstCurrentSet = true;
        steps.push({
          kind: 'practice',
          title: `${course.code || course.titleEs}: Examen de práctica con IA`,
          detail: 'Prepárate antes del examen real.',
          courseId: e.courseId,
          moduleId: null,
          done: courseDone,
          current,
        });
      }

      // Real exam step.
      {
        const done = doneModuleIds.has(examModule.id) || courseDone;
        const current = lessonsAllDone && !done && !firstCurrentSet;
        if (current) firstCurrentSet = true;
        steps.push({
          kind: 'exam',
          title: `${course.code || course.titleEs}: Examen final`,
          detail: 'Aprueba con 90% para obtener tu certificado.',
          courseId: e.courseId,
          moduleId: examModule.id,
          done,
          current,
        });
      }

      // Certificate milestone.
      steps.push({
        kind: 'certificate',
        title: `${course.code || course.titleEs}: Certificado DC-3`,
        detail: courseDone
          ? 'Certificado emitido.'
          : 'Se emite al aprobar el examen.',
        courseId: e.courseId,
        moduleId: null,
        done: courseDone,
        current: false,
      });
    }

    const completedSteps = steps.filter((s) => s.done).length;

    const intro = await this.buildIntro(userId, {
      courses: ranked.length,
      completedSteps,
      totalSteps: steps.length,
      nextTitle: steps.find((s) => s.current)?.title ?? null,
    });

    return {
      intro,
      totalSteps: steps.length,
      completedSteps,
      steps,
    };
  }

  /** Short AI framing for the plan; falls back to a template. */
  private async buildIntro(userId: string, facts: any): Promise<string> {
    const policy = await this.policy.get();
    const apiKey = policy.coachEnabled
      ? await this.settings.resolve('anthropic_api_key')
      : null;

    if (apiKey && facts.totalSteps > 0) {
      try {
        const system = [
          'Eres el asistente de estudio de PROCHECK (capacitación en seguridad laboral STPS/DC-3).',
          'Escribe UNA sola frase breve (máx 25 palabras) que motive al estudiante a seguir su plan de estudio, en español de México.',
          'Responde solo con la frase, sin comillas ni JSON.',
          this.policy.buildGuardrails(policy),
        ].join('\n');
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: MODEL_ID,
            max_tokens: 120,
            system,
            messages: [
              {
                role: 'user',
                content: `Datos: ${JSON.stringify(facts)}`,
              },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            content?: Array<{ type: string; text?: string }>;
            usage?: { input_tokens?: number; output_tokens?: number };
          };
          const txt = (data.content || [])
            .filter((c) => c.type === 'text')
            .map((c) => c.text)
            .join('')
            .trim()
            .replace(/^["']|["']$/g, '');
          if (txt) {
            await this.usage.record({
              kind: 'study_plan',
              userId,
              input: 'plan de estudio',
              summary: txt.slice(0, 80),
              inputTokens: data.usage?.input_tokens ?? 0,
              outputTokens: data.usage?.output_tokens ?? 0,
            });
            return txt.slice(0, 220);
          }
        }
      } catch (e) {
        this.logger.warn(`Study-plan intro AI failed: ${(e as Error).message}`);
      }
    }

    // Fallback.
    if (facts.completedSteps >= facts.totalSteps) {
      return '¡Completaste todo tu plan de estudio! Excelente trabajo.';
    }
    const remaining = facts.totalSteps - facts.completedSteps;
    return `Tu plan de estudio tiene ${remaining} paso(s) por completar. Sigue el orden sugerido para obtener tu certificado.`;
  }
}
