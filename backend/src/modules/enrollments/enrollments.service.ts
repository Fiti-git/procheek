import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Enrollment } from './enrollment.entity';
import { ModuleCompletion } from './module-completion.entity';
import { VideoWatch } from './video-watch.entity';
import { CreateEnrollmentDto } from './dto/create-enrollment.dto';
import { UpdateProgressDto } from './dto/update-progress.dto';
import { ReportWatchDto } from './dto/report-watch.dto';
import { Role } from '../../common/roles';
import { User } from '../users/user.entity';
import { Course } from '../courses/course.entity';
import { CourseModule } from '../courses/course-module.entity';
import { ModuleBlock } from '../courses/module-block.entity';
import { BlockCompletion } from './block-completion.entity';
import { CertificatesService } from '../certificates/certificates.service';
import { latestEnrollmentPerCourse } from '../../common/latest-enrollments';
import {
  lessonModulesOf,
  contentProgressPct,
} from '../../common/course-progress';

export interface RequestUser {
  userId: string;
  email: string;
  role: Role;
}

/** An enrollment of the requesting user, enriched with its completion counts. */
export interface MyEnrollment extends Enrollment {
  /** Alias of progressPct, for clients that read `progress`. */
  progress: number;
  /** Completed content modules (the final exam is excluded). */
  modulesCompleted: number;
  /** Content modules in the course (the final exam is excluded). */
  totalModules: number;
  isCompleted: boolean;
  /** ISO timestamp of the learner's most recent completion, or null. */
  lastActivityAt: string | null;
}

@Injectable()
export class EnrollmentsService {
  constructor(
    @InjectRepository(Enrollment) private readonly repo: Repository<Enrollment>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(CourseModule) private readonly modules: Repository<CourseModule>,
    @InjectRepository(ModuleCompletion) private readonly completions: Repository<ModuleCompletion>,
    @InjectRepository(VideoWatch) private readonly watches: Repository<VideoWatch>,
    @InjectRepository(ModuleBlock) private readonly blocks: Repository<ModuleBlock>,
    @InjectRepository(BlockCompletion)
    private readonly blockCompletions: Repository<BlockCompletion>,
    private readonly certificates: CertificatesService,
  ) {}

  /**
   * Of the given modules, the ones that actually have authored blocks.
   *
   * Only these can gate sequential access: a ModuleCompletion row is written
   * only once every block of a module is complete, so a module with zero
   * blocks can never earn one. Requiring it would lock the rest of the course
   * permanently — and on production every one of the 7 real courses ships an
   * empty "Módulo 3 — Contenido técnico y procedimientos", while FREE-8854 has
   * no blocks at all. Mirrors assertExamUnlocked in courses.controller.ts and
   * assertModuleUnlocked in blocks.service.ts so all gates agree.
   *
   * One grouped count query rather than one per module.
   */
  private async modulesWithBlocks(
    candidates: CourseModule[],
  ): Promise<CourseModule[]> {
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

  async getVideoWatch(enrollmentId: string, moduleId: string, actor: RequestUser) {
    const enr = await this.repo.findOne({ where: { id: enrollmentId } });
    if (!enr) throw new NotFoundException('Enrollment not found');
    if (enr.userId !== actor.userId && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Cannot access');
    }
    return this.watches.findOne({ where: { enrollmentId, moduleId } });
  }

  async reportVideoWatch(
    enrollmentId: string,
    moduleId: string,
    dto: ReportWatchDto,
    actor: RequestUser,
  ) {
    const enr = await this.repo.findOne({ where: { id: enrollmentId } });
    if (!enr) throw new NotFoundException('Enrollment not found');
    if (enr.userId !== actor.userId && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Cannot update');
    }
    const module = await this.modules.findOne({ where: { id: moduleId, courseId: enr.courseId } });
    if (!module) throw new NotFoundException('Module not part of this course');

    let watch = await this.watches.findOne({ where: { enrollmentId, moduleId } });
    if (!watch) {
      watch = this.watches.create({
        enrollmentId,
        moduleId,
        positionSec: dto.positionSec,
        maxPositionSec: dto.positionSec,
        durationSec: dto.durationSec ?? null,
      });
    } else {
      watch.positionSec = dto.positionSec;
      if (dto.positionSec > watch.maxPositionSec) watch.maxPositionSec = dto.positionSec;
      if (dto.durationSec != null) watch.durationSec = dto.durationSec;
    }
    await this.watches.save(watch);

    // Auto-complete the module when the learner has reached ≥ 90% of the video.
    let autoCompleted = false;
    if (watch.durationSec && watch.durationSec > 0 && watch.maxPositionSec / watch.durationSec >= 0.9) {
      const already = await this.completions.findOne({ where: { enrollmentId, moduleId } });
      if (!already) {
        await this.completions.save(this.completions.create({ enrollmentId, moduleId }));
        autoCompleted = true;

        // Count CONTENT only: the final exam is not a lesson, and dividing by
        // every module wrote an 80% that contradicted the 100% the read path
        // reported for the same learner (BUG-018/BUG-033).
        const allModules = await this.modules.find({
          where: { courseId: enr.courseId },
          order: { position: 'ASC' },
        });
        const lessonIds = new Set(lessonModulesOf(allModules).map((m) => m.id));
        const completionRows = await this.completions.find({ where: { enrollmentId } });
        const done = completionRows.filter((c) => lessonIds.has(c.moduleId)).length;
        const totalModules = lessonIds.size;
        const pct = contentProgressPct(done, totalModules);
        if (pct > enr.progressPct) {
          enr.progressPct = Math.min(99, pct);
          await this.repo.save(enr);
        }
      }
    }

    return {
      positionSec: watch.positionSec,
      maxPositionSec: watch.maxPositionSec,
      durationSec: watch.durationSec,
      watchedPct: watch.durationSec
        ? Math.round((watch.maxPositionSec / watch.durationSec) * 100)
        : null,
      autoCompleted,
      progressPct: enr.progressPct,
    };
  }

  async listMyCompletions(enrollmentId: string, actor: RequestUser) {
    const enr = await this.repo.findOne({ where: { id: enrollmentId } });
    if (!enr) throw new NotFoundException('Enrollment not found');
    if (enr.userId !== actor.userId && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Cannot access');
    }
    return this.completions.find({ where: { enrollmentId }, order: { completedAt: 'ASC' } });
  }

  async completeModule(enrollmentId: string, moduleId: string, actor: RequestUser) {
    const enr = await this.repo.findOne({ where: { id: enrollmentId } });
    if (!enr) throw new NotFoundException('Enrollment not found');
    if (enr.userId !== actor.userId && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Cannot update this enrollment');
    }
    const module = await this.modules.findOne({ where: { id: moduleId, courseId: enr.courseId } });
    if (!module) throw new NotFoundException('Module not part of this course');

    // Sequential unlocking (BUG-038): a module cannot be completed while an
    // earlier module of the same course is still outstanding. Admins acting
    // on someone else's enrollment are exempt (remediation / corrections).
    if (actor.role !== Role.PRINCIPAL_ADMIN) {
      const doneRows = await this.completions.find({ where: { enrollmentId } });
      const doneIds = new Set(doneRows.map((c) => c.moduleId));
      // Re-completing a module the learner already finished is always allowed.
      if (!doneIds.has(moduleId)) {
        const all = await this.modules.find({
          where: { courseId: enr.courseId },
          order: { position: 'ASC' },
        });
        // Empty modules can never be completed, so they must not gate.
        const required = await this.modulesWithBlocks(
          all.filter((m) => m.position < module.position),
        );
        const firstPending = required.find((m) => !doneIds.has(m.id));
        if (firstPending) {
          throw new ForbiddenException(
            `Completa primero el módulo ${firstPending.position}: ${firstPending.titleEs}`,
          );
        }
      }
    }

    const existing = await this.completions.findOne({ where: { enrollmentId, moduleId } });
    if (!existing) {
      await this.completions.save(this.completions.create({ enrollmentId, moduleId }));
    }

    // Same content-only denominator as /enrollments/me and the auto-complete
    // path above; these three disagreed before (BUG-018/BUG-033).
    const allModules = await this.modules.find({
      where: { courseId: enr.courseId },
      order: { position: 'ASC' },
    });
    const lessonIds = new Set(lessonModulesOf(allModules).map((m) => m.id));
    const completionRows = await this.completions.find({ where: { enrollmentId } });
    const done = completionRows.filter((c) => lessonIds.has(c.moduleId)).length;
    const totalModules = lessonIds.size;
    const pctFromModules = contentProgressPct(done, totalModules);

    // Only bump; never regress. Never auto-complete the enrollment here — quiz gates that.
    if (pctFromModules > enr.progressPct) {
      enr.progressPct = Math.min(99, pctFromModules); // quiz still needed to hit 100
      await this.repo.save(enr);
    }
    return {
      enrollmentId: enr.id,
      moduleId,
      modulesCompleted: done,
      totalModules,
      progressPct: enr.progressPct,
    };
  }

  async create(dto: CreateEnrollmentDto, actor: RequestUser): Promise<Enrollment> {
    const course = await this.courses.findOne({ where: { id: dto.courseId } });
    if (!course) throw new NotFoundException('Course not found');
    if (!course.isPublished && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new BadRequestException('Course is not available for enrollment');
    }

    const targetUserId = dto.userId ?? actor.userId;

    // Only admins/company admins may enroll someone else.
    if (targetUserId !== actor.userId) {
      if (![Role.PRINCIPAL_ADMIN, Role.CLIENT_ADMIN, Role.CLIENT].includes(actor.role)) {
        throw new ForbiddenException('Cannot enroll another user');
      }
      const target = await this.users.findOne({ where: { id: targetUserId } });
      if (!target) throw new NotFoundException('User not found');

      // Company admin/client can only enroll users in their own company (or its subcontractors).
      if (actor.role !== Role.PRINCIPAL_ADMIN) {
        const acting = await this.users.findOne({ where: { id: actor.userId } });
        if (!acting?.companyId) throw new ForbiddenException('User has no company');
        // Allowed if target belongs to same company (parent-child handled at company scope elsewhere).
        if (target.companyId !== acting.companyId) {
          throw new ForbiddenException('Cannot enroll user outside your company');
        }
      }
    }

    // Look for any existing enrollment. If an ACTIVE one exists, block —
    // an active enrollment must be finished (or cancelled) before starting again.
    // If the most recent one is COMPLETED, allow re-enrollment as a recertification.
    const existing = await this.repo.find({
      where: { userId: targetUserId, courseId: dto.courseId },
      order: { enrolledAt: 'DESC' },
    });
    const activeOne = existing.find((e) => e.status === 'active');
    if (activeOne) {
      throw new ConflictException('Already enrolled in this course');
    }
    const previous = existing[0] ?? null; // may be completed / expired / cancelled

    const target = await this.users.findOne({ where: { id: targetUserId } });
    const entity = this.repo.create({
      userId: targetUserId,
      courseId: dto.courseId,
      companyId: target?.companyId ?? null,
      status: 'active',
      progressPct: 0,
      recertificationOf: previous?.status === 'completed' ? previous.id : null,
    });
    return this.repo.save(entity);
  }

  /**
   * The learner's own enrollments — ONE row per course, enriched with the
   * module-completion counts that back the percentage.
   *
   * Every figure here is derived from rows keyed by this enrollment's id,
   * and enrollment ids are only ever fetched with `userId: actor.userId`, so
   * the response cannot carry another user's progress (BUG-031). The counts
   * are included so the UI can render "Module N of M" from the same source as
   * the percentage instead of a second, divergent client-side tally
   * (BUG-018).
   */
  async listMine(actor: RequestUser): Promise<MyEnrollment[]> {
    const rows = await this.repo.find({
      where: { userId: actor.userId },
      order: { enrolledAt: 'DESC' },
    });

    // Collapse recertifications / historical rows to the row that represents
    // the learner's current standing in each course.
    const deduped = latestEnrollmentPerCourse(rows);

    const out: MyEnrollment[] = [];
    for (const enr of deduped) {
      const allModules = await this.modules.find({
        where: { courseId: enr.courseId },
        order: { position: 'ASC' },
      });
      // Course-content progress EXCLUDES the final exam (the last module by
      // convention), because passing the exam is what issues the DC-3 — it is
      // the step after the content, not part of it. certificateProgress() in
      // ai-study-plan uses the same denominator; they disagreed before, so
      // NOM-001 at 4/5 read 80% on the card and 100% on "Camino a tu
      // certificado" (BUG-018).
      // `slice(0, -1)` drops the exam, matching certificateProgress exactly —
      // including the degenerate case of a course with a single module, which
      // then has no content modules and so reports 0 of 0.
      const lessonModules = lessonModulesOf(allModules);
      const lessonModuleIds = new Set(lessonModules.map((m) => m.id));
      const totalModules = lessonModules.length;

      const completionRows = await this.completions.find({
        where: { enrollmentId: enr.id },
      });
      const completedContent = completionRows.filter((c) =>
        lessonModuleIds.has(c.moduleId),
      ).length;

      // When the learner last did anything in this course. Lets the dashboard
      // resume the course they most recently studied rather than the one with
      // the highest percentage (BUG-033). Block completions matter as much as
      // module completions here: studying a lesson without finishing the whole
      // module is still the most recent activity, and that was exactly the
      // reported case ("the last studied lesson was from NOM-017").
      const lastBlock = await this.blockCompletions
        .createQueryBuilder('bc')
        .select('MAX(bc.completed_at)', 'max')
        .where('bc.enrollment_id = :id', { id: enr.id })
        .getRawOne<{ max: Date | string | null }>();
      const stamps = [
        ...completionRows.map((c) => new Date(c.completedAt).getTime()),
        ...(lastBlock?.max ? [new Date(lastBlock.max).getTime()] : []),
      ].filter((t) => Number.isFinite(t) && t > 0);
      const lastActivityAt =
        stamps.length > 0 ? new Date(Math.max(...stamps)).toISOString() : null;

      const isCompleted =
        enr.status === 'completed' || (enr.progressPct ?? 0) >= 100;
      // A passed course counts all its content as done even where per-module
      // rows are missing (bulk imports, older enrollments) — again matching
      // certificateProgress, so both screens report the same N of M.
      const modulesCompleted = isCompleted ? totalModules : completedContent;
      // Single source of truth for the bar: the stored percentage, floored by
      // what the learner has actually completed. Completion of the course is
      // decided by the exam (status), never by the client.
      const derived =
        totalModules > 0
          ? Math.round((modulesCompleted / totalModules) * 100)
          : 0;
      const progressPct = isCompleted
        ? 100
        : Math.min(99, Math.max(enr.progressPct ?? 0, derived));

      out.push({
        ...enr,
        progressPct,
        lastActivityAt,
        // Legacy alias: several screens read `progress`. Keep both in step so
        // a client reading either gets the same (correct) number.
        progress: progressPct,
        modulesCompleted,
        totalModules,
        isCompleted,
      });
    }
    return out;
  }

  async bulkAssign(
    courseId: string,
    userIds: string[],
    actor: RequestUser,
  ): Promise<{ courseId: string; assigned: number; skipped: number; enrollmentIds: string[] }> {
    if (userIds.length === 0) throw new BadRequestException('userIds is empty');

    const course = await this.courses.findOne({ where: { id: courseId } });
    if (!course) throw new NotFoundException('Course not found');

    // Scope: same rules as single-user enroll.
    let allowedIds = userIds;
    if (actor.role !== Role.PRINCIPAL_ADMIN) {
      if (![Role.CLIENT_ADMIN, Role.CLIENT].includes(actor.role)) {
        throw new ForbiddenException('Cannot bulk-assign');
      }
      const acting = await this.users.findOne({ where: { id: actor.userId } });
      if (!acting?.companyId) throw new ForbiddenException('User has no company');
      const targets = await this.users.find({ where: { id: In(userIds) } });
      allowedIds = targets
        .filter((u) => u.companyId === acting.companyId)
        .map((u) => u.id);
      if (allowedIds.length === 0) {
        throw new ForbiddenException('None of the users are in your company');
      }
    }

    const created: string[] = [];
    let skipped = 0;
    for (const uid of allowedIds) {
      const already = await this.repo.findOne({ where: { userId: uid, courseId, status: 'active' } });
      if (already) { skipped++; continue; }
      const target = await this.users.findOne({ where: { id: uid } });
      if (!target) { skipped++; continue; }
      // Link to prior completed enrollment as a recert if present.
      const prior = await this.repo.findOne({
        where: { userId: uid, courseId, status: 'completed' },
        order: { enrolledAt: 'DESC' },
      });
      const enr = await this.repo.save(this.repo.create({
        userId: uid,
        courseId,
        companyId: target.companyId ?? null,
        status: 'active',
        progressPct: 0,
        recertificationOf: prior?.id ?? null,
      }));
      created.push(enr.id);
    }
    return { courseId, assigned: created.length, skipped, enrollmentIds: created };
  }

  async list(actor: RequestUser): Promise<Enrollment[] | MyEnrollment[]> {
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      return this.repo.find({ order: { enrolledAt: 'DESC' } });
    }
    if (actor.role === Role.CLIENT || actor.role === Role.CLIENT_ADMIN) {
      const acting = await this.users.findOne({ where: { id: actor.userId } });
      if (!acting?.companyId) return [];
      // Own company + subcontractor employees' enrollments.
      const memberIds = await this.users
        .createQueryBuilder('u')
        .select('u.id')
        .where('u.company_id = :cid', { cid: acting.companyId })
        .getRawMany();
      const ids = memberIds.map((r) => r.u_id);
      if (ids.length === 0) return [];
      return this.repo.find({ where: { userId: In(ids) }, order: { enrolledAt: 'DESC' } });
    }
    return this.listMine(actor);
  }

  async updateProgress(id: string, dto: UpdateProgressDto, actor: RequestUser): Promise<Enrollment> {
    const enr = await this.repo.findOne({ where: { id } });
    if (!enr) throw new NotFoundException('Enrollment not found');
    if (enr.userId !== actor.userId && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Cannot update this enrollment');
    }
    enr.progressPct = dto.progressPct;
    if (dto.markCompleted || dto.progressPct >= 100) {
      enr.status = 'completed';
      enr.completedAt = new Date();
      enr.progressPct = 100;
    }
    const saved = await this.repo.save(enr);
    if (saved.progressPct === 100 && saved.status === 'completed') {
      // Only issue if no cert exists for this (userId, courseId) — issueForEnrollment
      // handles both enrollment-level and (user, course) level dedupe.
      // Wrapped: cert failure must NOT rollback the progress update.
      try {
        await this.certificates.issueForEnrollment(saved.id);
      } catch (err) {
        // Log and swallow — the learner still has their 100% progress.
        // eslint-disable-next-line no-console
        console.warn(`[enrollments] cert issue failed for enrollment ${saved.id}:`, (err as Error)?.message ?? err);
      }
    }
    return saved;
  }

  async cancel(id: string, actor: RequestUser): Promise<{ id: string; cancelled: true }> {
    const enr = await this.repo.findOne({ where: { id } });
    if (!enr) throw new NotFoundException('Enrollment not found');
    if (enr.userId !== actor.userId && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Cannot cancel this enrollment');
    }
    enr.status = 'cancelled';
    await this.repo.save(enr);
    return { id, cancelled: true };
  }

  async recertify(id: string, actor: RequestUser) {
    const enr = await this.repo.findOne({ where: { id } });
    if (!enr) throw new NotFoundException('Enrollment not found');
    if (enr.userId !== actor.userId && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Cannot recertify this enrollment');
    }
    if (enr.status !== 'completed') {
      throw new BadRequestException('Only completed enrollments can be recertified');
    }

    // If an active recert enrollment already exists for this course, return it.
    const existingActive = await this.repo.findOne({
      where: { userId: enr.userId, courseId: enr.courseId, status: 'active' },
    });
    if (existingActive) {
      return {
        id: existingActive.id,
        status: existingActive.status,
        progressPct: existingActive.progressPct,
        recertificationOf: existingActive.recertificationOf,
        message: 'Recertification already in progress',
      };
    }

    const fresh = await this.repo.save(this.repo.create({
      userId: enr.userId,
      courseId: enr.courseId,
      companyId: enr.companyId,
      status: 'active',
      progressPct: 0,
      recertificationOf: enr.id,
    }));

    return {
      id: fresh.id,
      status: fresh.status,
      progressPct: fresh.progressPct,
      recertificationOf: fresh.recertificationOf,
      message: 'Recertification started — a new enrollment was created linked to the previous one',
    };
  }
}
