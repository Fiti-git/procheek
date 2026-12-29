import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModuleBlock, BlockType } from './module-block.entity';
import { CourseModule as CourseModuleEntity } from './course-module.entity';
import { Course } from './course.entity';
import { BlockCompletion } from '../enrollments/block-completion.entity';
import { Enrollment } from '../enrollments/enrollment.entity';
import { ModuleCompletion } from '../enrollments/module-completion.entity';
import { isInteractiveBlock } from '../../common/interactive-blocks';
import { GamificationService } from '../gamification/gamification.service';
import { seedNom002Blocks } from './blocks.seed';

export interface UpsertBlockDto {
  id?: string;
  position: number;
  blockType: BlockType;
  narrationEs?: string | null;
  payload: Record<string, unknown>;
  required?: boolean;
}

@Injectable()
export class BlocksService {
  constructor(
    @InjectRepository(ModuleBlock)
    private readonly blocks: Repository<ModuleBlock>,
    @InjectRepository(CourseModuleEntity)
    private readonly modules: Repository<CourseModuleEntity>,
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(BlockCompletion)
    private readonly completions: Repository<BlockCompletion>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(ModuleCompletion)
    private readonly moduleCompletions: Repository<ModuleCompletion>,
    private readonly gamification: GamificationService,
  ) {}

  /**
   * Sequential unlocking (BUG-038).
   *
   * A module is reachable only when every earlier module of the same course
   * is already complete for this enrollment. Hiding the button in the sidebar
   * is not enough — a learner can deep-link straight to
   * /dashboard/courses/:id/learn/:moduleId — so the gate lives here, where
   * both reading a lesson's blocks and submitting a block completion pass
   * through it.
   *
   * The first incomplete module is always reachable (nothing earlier is
   * outstanding), and finished modules stay reachable for review.
   */
  private async assertModuleUnlocked(
    module: CourseModuleEntity,
    enrollmentId: string,
  ): Promise<void> {
    const earlier = await this.modules.find({
      where: { courseId: module.courseId },
      order: { position: 'ASC' },
    });
    const blocking = earlier.filter((m) => m.position < module.position);
    if (blocking.length === 0) return;

    const completed = await this.moduleCompletions.find({
      where: { enrollmentId },
    });
    const doneIds = new Set(completed.map((c) => c.moduleId));

    // Already finished this module → always allow a review pass.
    if (doneIds.has(module.id)) return;

    // Only modules that actually have authored blocks can gate. markComplete
    // writes a ModuleCompletion row only once EVERY block of a module is done,
    // so a module with zero blocks can never produce one — requiring it would
    // lock the rest of the course forever. That is live reality, not a
    // hypothesis: on production all 7 real courses ship an empty "Módulo 3 —
    // Contenido técnico y procedimientos", and FREE-8854 has no blocks at all.
    // Mirrors assertExamUnlocked in courses.controller.ts so both gates agree.
    const required = await this.modulesWithBlocks(blocking);
    const firstPending = required.find((m) => !doneIds.has(m.id));
    if (firstPending) {
      throw new ForbiddenException(
        `Completa primero el módulo ${firstPending.position}: ${firstPending.titleEs}`,
      );
    }
  }

  /**
   * Filters `candidates` down to the modules that have at least one authored
   * block, in their original order. One grouped count query, not N.
   */
  private async modulesWithBlocks(
    candidates: CourseModuleEntity[],
  ): Promise<CourseModuleEntity[]> {
    if (candidates.length === 0) return [];
    const counts = await this.blocks
      .createQueryBuilder('b')
      .select('b.module_id', 'moduleId')
      .addSelect('COUNT(*)', 'count')
      .where('b.module_id IN (:...ids)', { ids: candidates.map((m) => m.id) })
      .groupBy('b.module_id')
      .getRawMany<{ moduleId: string; count: string }>();
    const withBlocks = new Set(
      counts.filter((r) => Number(r.count) > 0).map((r) => r.moduleId),
    );
    return candidates.filter((m) => withBlocks.has(m.id));
  }

  async listForModule(moduleId: string) {
    return this.blocks.find({
      where: { moduleId },
      order: { position: 'ASC' },
    });
  }

  async seedReference() {
    return seedNom002Blocks(this.courses, this.modules, this.blocks);
  }

  async getCourseAiRules(courseId: string) {
    const course = await this.courses.findOne({ where: { id: courseId } });
    if (!course) throw new NotFoundException('No encontramos este curso.');
    return {
      courseId,
      title: course.titleEs,
      code: course.code,
      aiRules: course.aiRules ?? '',
    };
  }

  async setCourseAiRules(courseId: string, aiRules: string) {
    const course = await this.courses.findOne({ where: { id: courseId } });
    if (!course) throw new NotFoundException('No encontramos este curso.');
    course.aiRules = (aiRules || '').slice(0, 2000) || null;
    await this.courses.save(course);
    return { courseId, aiRules: course.aiRules ?? '' };
  }

  async listForStudent(moduleId: string, userId: string) {
    const blocks = await this.listForModule(moduleId);

    // Find user's active enrollment for this module's course.
    const module = await this.modules.findOne({ where: { id: moduleId } });
    if (!module) throw new NotFoundException('No encontramos este módulo.');

    const enrollment = await this.enrollments.findOne({
      where: { userId, courseId: module.courseId },
      order: { enrolledAt: 'DESC' },
    });

    if (enrollment) {
      await this.assertModuleUnlocked(module, enrollment.id);
    }

    const completions = enrollment
      ? await this.completions.find({
          where: { enrollmentId: enrollment.id, moduleId },
        })
      : [];
    const doneIds = new Set(completions.map((c) => c.blockId));

    // Strip correct answers from question payloads when sending to students.
    const sanitized = blocks.map((b) => {
      const base = {
        id: b.id,
        position: b.position,
        blockType: b.blockType,
        narrationEs: b.narrationEs,
        required: b.required,
        completed: doneIds.has(b.id),
      };
      if (b.blockType === 'question') {
        const payload = b.payload as {
          prompt?: string;
          options?: Array<{ id: string; text: string }>;
          multi?: boolean;
          timed?: boolean;
          timeSeconds?: number;
          confidence?: boolean;
        };
        return {
          ...base,
          payload: {
            prompt: payload.prompt,
            multi: !!payload.multi,
            // Pass through the interaction flags (no answers here).
            timed: !!payload.timed,
            timeSeconds: payload.timeSeconds,
            confidence: !!payload.confidence,
            options: (payload.options || []).map((o) => ({
              id: o.id,
              text: o.text,
            })),
          },
        };
      }
      if (b.blockType === 'interactive_video') {
        // Strip the `correct` flag from each checkpoint's options.
        const payload = b.payload as {
          videoUrl?: string;
          checkpoints?: Array<{
            id: string;
            atSeconds: number;
            prompt: string;
            options: Array<{ id: string; text: string }>;
          }>;
        };
        return {
          ...base,
          payload: {
            videoUrl: payload.videoUrl,
            checkpoints: (payload.checkpoints || []).map((c) => ({
              id: c.id,
              atSeconds: c.atSeconds,
              prompt: c.prompt,
              options: (c.options || []).map((o) => ({
                id: o.id,
                text: o.text,
              })),
            })),
          },
        };
      }
      if (b.blockType === 'label_diagram') {
        // Keep target positions; shuffle the draggable labels.
        const payload = b.payload as {
          prompt?: string;
          imageUrl?: string;
          targets?: Array<{ id: string; x: number; y: number; label?: string }>;
          labels?: Array<{ id: string; text: string }>;
        };
        const labels = [...(payload.labels || [])];
        for (let i = labels.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [labels[i], labels[j]] = [labels[j], labels[i]];
        }
        return {
          ...base,
          payload: {
            prompt: payload.prompt,
            imageUrl: payload.imageUrl,
            targets: (payload.targets || []).map((t) => ({
              id: t.id,
              x: t.x,
              y: t.y,
            })),
            labels,
          },
        };
      }
      if (b.blockType === 'slider') {
        // Strip the answer + tolerance; keep the scale.
        const payload = b.payload as {
          prompt?: string;
          min?: number;
          max?: number;
          step?: number;
          unit?: string;
        };
        return {
          ...base,
          payload: {
            prompt: payload.prompt,
            min: payload.min,
            max: payload.max,
            step: payload.step,
            unit: payload.unit,
          },
        };
      }
      if (b.blockType === 'sorting') {
        // Strip the correct bucketId from items and shuffle them.
        const payload = b.payload as {
          prompt?: string;
          buckets?: Array<{ id: string; label: string }>;
          items?: Array<{ id: string; text: string }>;
        };
        const items = [...(payload.items || [])].map((it) => ({
          id: it.id,
          text: it.text,
        }));
        for (let i = items.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [items[i], items[j]] = [items[j], items[i]];
        }
        return {
          ...base,
          payload: { prompt: payload.prompt, buckets: payload.buckets, items },
        };
      }
      if (b.blockType === 'fill_blank') {
        // Strip the correct answer; keep options (for a dropdown) if present.
        const payload = b.payload as {
          prompt?: string;
          segments?: Array<{ text?: string; blankId?: string }>;
          blanks?: Array<{ id: string; answer: string; options?: string[] }>;
        };
        return {
          ...base,
          payload: {
            prompt: payload.prompt,
            segments: payload.segments,
            blanks: (payload.blanks || []).map((bl) => ({
              id: bl.id,
              options: bl.options,
            })),
          },
        };
      }
      if (b.blockType === 'matching') {
        // Send the two columns separately with the right column shuffled, so
        // the correct pairing never leaves the server.
        const payload = b.payload as {
          prompt?: string;
          pairs?: Array<{ id: string; left: string; right: string }>;
        };
        const pairs = payload.pairs || [];
        const lefts = pairs.map((p) => ({ id: p.id, text: p.left }));
        const rights = pairs.map((p) => ({ id: p.id, text: p.right }));
        for (let i = rights.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [rights[i], rights[j]] = [rights[j], rights[i]];
        }
        return {
          ...base,
          payload: { prompt: payload.prompt, lefts, rights },
        };
      }
      if (b.blockType === 'ordering') {
        // Items are stored in the CORRECT order. Send them shuffled so the
        // student has to sort them; the real order never leaves the server.
        const payload = b.payload as {
          prompt?: string;
          items?: Array<{ id: string; text: string }>;
        };
        const items = [...(payload.items || [])];
        for (let i = items.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [items[i], items[j]] = [items[j], items[i]];
        }
        return {
          ...base,
          payload: {
            prompt: payload.prompt,
            items: items.map((it) => ({ id: it.id, text: it.text })),
          },
        };
      }
      return { ...base, payload: b.payload };
    });

    return {
      blocks: sanitized,
      enrollmentId: enrollment?.id ?? null,
      totalBlocks: blocks.length,
      completedBlocks: doneIds.size,
    };
  }

  async upsertBlocks(moduleId: string, incoming: UpsertBlockDto[]) {
    const module = await this.modules.findOne({ where: { id: moduleId } });
    if (!module) throw new NotFoundException('No encontramos este módulo.');

    // Simple strategy: wipe existing blocks for module and insert fresh.
    // Avoids orphan positions and duplicate-id headaches. Block completions
    // ON DELETE CASCADE will be wiped — admin should know editing a published
    // lesson resets student progress on it.
    await this.blocks.delete({ moduleId });

    if (incoming.length === 0) return { count: 0 };
    const rows = incoming.map((b) =>
      this.blocks.create({
        moduleId,
        position: b.position,
        blockType: b.blockType,
        narrationEs: b.narrationEs ?? null,
        payload: b.payload,
        required: b.required ?? true,
      }),
    );
    await this.blocks.save(rows);
    return { count: rows.length };
  }

  async markComplete(
    userId: string,
    blockId: string,
    result: Record<string, unknown> | null,
  ) {
    const block = await this.blocks.findOne({ where: { id: blockId } });
    if (!block) throw new NotFoundException('No encontramos este contenido.');

    const module = await this.modules.findOne({
      where: { id: block.moduleId },
    });
    if (!module) throw new NotFoundException('No encontramos este módulo.');

    const enrollment = await this.enrollments.findOne({
      where: { userId, courseId: module.courseId },
      order: { enrolledAt: 'DESC' },
    });
    if (!enrollment) throw new NotFoundException('No estás inscrito en este curso.');

    // Same sequential gate as reading the lesson, so a crafted POST cannot
    // complete blocks in a module the learner has not unlocked (BUG-038).
    await this.assertModuleUnlocked(module, enrollment.id);

    // Reject incorrect question answers so the block stays incomplete until
    // the learner picks the right option.
    if (block.blockType === 'question') {
      const payload = block.payload as {
        options?: Array<{ id: string; correct?: boolean }>;
      };
      const chosen = (result?.chosen as string | string[]) ?? null;
      const chosenIds = Array.isArray(chosen) ? chosen : chosen ? [chosen] : [];
      const correctIds = (payload.options || [])
        .filter((o) => o.correct)
        .map((o) => o.id);
      const allCorrect =
        chosenIds.length === correctIds.length &&
        chosenIds.every((id) => correctIds.includes(id));
      if (!allCorrect) {
        return { ok: false, correct: false };
      }
    }

    // Reject incorrect orderings so the block stays incomplete until the
    // learner sorts the items into the stored (correct) sequence.
    if (block.blockType === 'ordering') {
      const payload = block.payload as {
        items?: Array<{ id: string }>;
      };
      const correctOrder = (payload.items || []).map((it) => it.id);
      const submitted = (result?.order as string[]) ?? [];
      const correct =
        submitted.length === correctOrder.length &&
        submitted.every((id, i) => id === correctOrder[i]);
      if (!correct) {
        return { ok: false, correct: false };
      }
    }

    // Matching: every left must be paired with its own right (same id).
    if (block.blockType === 'matching') {
      const payload = block.payload as {
        pairs?: Array<{ id: string }>;
      };
      const ids = (payload.pairs || []).map((p) => p.id);
      const matches = (result?.matches as Record<string, string>) ?? {};
      const allCorrect =
        ids.length > 0 && ids.every((id) => matches[id] === id);
      if (!allCorrect) {
        return { ok: false, correct: false };
      }
    }

    // Sorting: every item must land in its correct bucket.
    if (block.blockType === 'sorting') {
      const payload = block.payload as {
        items?: Array<{ id: string; bucketId: string }>;
      };
      const items = payload.items || [];
      const placements = (result?.placements as Record<string, string>) ?? {};
      const allCorrect =
        items.length > 0 &&
        items.every((it) => placements[it.id] === it.bucketId);
      if (!allCorrect) {
        return { ok: false, correct: false };
      }
    }

    // Fill-in-the-blank: every blank must match its answer (case-insensitive).
    if (block.blockType === 'fill_blank') {
      const payload = block.payload as {
        blanks?: Array<{ id: string; answer: string }>;
      };
      const blanks = payload.blanks || [];
      const answers = (result?.answers as Record<string, string>) ?? {};
      const norm = (s: string) =>
        (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const allCorrect =
        blanks.length > 0 &&
        blanks.every((bl) => norm(answers[bl.id]) === norm(bl.answer));
      if (!allCorrect) {
        return { ok: false, correct: false };
      }
    }

    // Label the diagram: every label must land on its matching target
    // (a label is correct when its targetId equals its own id).
    if (block.blockType === 'label_diagram') {
      const payload = block.payload as {
        labels?: Array<{ id: string }>;
      };
      const labels = payload.labels || [];
      const placements = (result?.placements as Record<string, string>) ?? {};
      const allCorrect =
        labels.length > 0 && labels.every((l) => placements[l.id] === l.id);
      if (!allCorrect) {
        return { ok: false, correct: false };
      }
    }

    // Slider: the chosen value must be within tolerance of the answer.
    if (block.blockType === 'slider') {
      const payload = block.payload as {
        answer?: number;
        tolerance?: number;
      };
      const answer = Number(payload.answer);
      const tol = Number(payload.tolerance ?? 0);
      const value = Number(result?.value);
      const correct =
        Number.isFinite(value) &&
        Number.isFinite(answer) &&
        Math.abs(value - answer) <= tol;
      if (!correct) {
        return { ok: false, correct: false };
      }
    }

    // Interactive video: every checkpoint's chosen option must be correct.
    if (block.blockType === 'interactive_video') {
      const payload = block.payload as {
        checkpoints?: Array<{
          id: string;
          options: Array<{ id: string; correct?: boolean }>;
        }>;
      };
      const checkpoints = payload.checkpoints || [];
      const chosen =
        (result?.checkpointAnswers as Record<string, string>) ?? {};
      const allCorrect =
        checkpoints.length > 0 &&
        checkpoints.every((c) => {
          const correctId = (c.options || []).find((o) => o.correct)?.id;
          return correctId && chosen[c.id] === correctId;
        });
      if (!allCorrect) {
        return { ok: false, correct: false };
      }
    }

    // Scenario: reaching a "bad" ending is the wrong decision, so it must not
    // complete the block (BUG-037). The client also blocks this, but the
    // server is the one that writes the completion row, so it decides.
    if (block.blockType === 'scenario') {
      if (result?.outcome === 'bad') {
        return { ok: false, correct: false };
      }
    }

    // find_hazards is exploratory (non-graded): tapping every hazard completes
    // it, which the client enforces, so we accept the completion as-is.

    const row = this.completions.create({
      enrollmentId: enrollment.id,
      blockId,
      moduleId: block.moduleId,
      result,
    });
    await this.completions
      .createQueryBuilder()
      .insert()
      .values(row)
      .orIgnore()
      .execute();

    // If every required block in the module is now complete, mark the whole
    // module complete in the existing module_completions table, which the
    // enrollment progress logic already understands.
    // Only INTERACTIVE blocks can gate the module (BUG-056). The player never
    // posts a completion for a passive text/callout/image block, so counting
    // those here meant a module could never be completed: the lesson bar hit
    // 100% and "Siguiente" unlocked, but no ModuleCompletion row was written
    // and the next module was refused with "Completa primero el módulo 1".
    const all = await this.blocks.find({
      where: { moduleId: block.moduleId, required: true },
    });
    const gating = all.filter((b) => isInteractiveBlock(b.blockType));
    const gatingIds = new Set(gating.map((b) => b.id));
    const doneRows = await this.completions.find({
      where: { enrollmentId: enrollment.id, moduleId: block.moduleId },
    });
    const completed = doneRows.filter((r) => gatingIds.has(r.blockId)).length;
    // A module whose required blocks are all passive has nothing to answer, so
    // reading it through is completing it.
    const allDone = gating.length === 0 ? all.length > 0 : completed >= gating.length;

    // Award XP for completing this block.
    const blockReward = await this.gamification.onBlockComplete(userId);

    let lessonReward:
      | Awaited<ReturnType<GamificationService['onLessonComplete']>>
      | null = null;

    if (allDone) {
      const inserted = await this.moduleCompletions
        .createQueryBuilder()
        .insert()
        .values({
          enrollmentId: enrollment.id,
          moduleId: block.moduleId,
        })
        .orIgnore()
        .execute();
      // Only award lesson XP the first time this module is completed.
      if (inserted.identifiers.length > 0) {
        lessonReward = await this.gamification.onLessonComplete(userId);
      }
    }

    const newBadges = [
      ...blockReward.newBadges,
      ...(lessonReward?.newBadges ?? []),
    ];

    return {
      ok: true,
      correct: true,
      moduleComplete: allDone,
      xpAwarded:
        blockReward.awarded + (lessonReward ? lessonReward.awarded : 0),
      newBadges,
      stats: lessonReward
        ? {
            xp: lessonReward.xp,
            streakDays: lessonReward.streakDays,
            lessonsCompleted: lessonReward.lessonsCompleted,
          }
        : null,
    };
  }
}
