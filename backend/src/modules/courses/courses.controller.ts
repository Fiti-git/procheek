import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CoursesService } from './courses.service';
import { CreateCourseDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { UpsertModulesDto } from './dto/upsert-modules.dto';
import { Put } from '@nestjs/common';
import { Roles } from '../../common/roles.decorator';
import { RolesGuard } from '../../common/roles.guard';
import { Role } from '../../common/roles';
import { Course } from './course.entity';
import { CourseModule as CourseModuleEntity } from './course-module.entity';
import { ModuleBlock } from './module-block.entity';
import { Enrollment } from '../enrollments/enrollment.entity';
import { ModuleCompletion } from '../enrollments/module-completion.entity';
import { CertificatesService } from '../certificates/certificates.service';
import { getQuizForCode, toPublicQuiz, GENERIC_QUIZ } from './quiz-bank';

@Controller('courses')
export class CoursesController {
  constructor(
    private readonly svc: CoursesService,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Enrollment) private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(CourseModuleEntity)
    private readonly courseModules: Repository<CourseModuleEntity>,
    @InjectRepository(ModuleBlock)
    private readonly moduleBlocks: Repository<ModuleBlock>,
    @InjectRepository(ModuleCompletion)
    private readonly moduleCompletions: Repository<ModuleCompletion>,
    private readonly certificates: CertificatesService,
  ) {}

  /**
   * BUG-042: the final exam must not be reachable by URL before the course
   * content is done. The exam is the LAST module by position; every module
   * before it has to be completed for this enrollment. Hiding the button in
   * the UI is not enough — POST /courses/:id/quiz/submit issues a real DC-3,
   * so the rule is enforced here, server-side.
   *
   * Returns the enrollment once the learner is allowed to sit the exam.
   */
  private async assertExamUnlocked(courseId: string, userId: string) {
    const enr = await this.enrollments.findOne({
      where: { userId, courseId },
      order: { enrolledAt: 'DESC' },
    });
    if (!enr) {
      throw new ForbiddenException('No estás inscrito en este curso.');
    }

    const modules = await this.courseModules.find({
      where: { courseId },
      order: { position: 'ASC' },
    });
    // No modules authored yet: nothing to gate on, keep the old behaviour.
    if (modules.length === 0) return enr;

    const examPosition = modules[modules.length - 1].position;
    const candidates = modules.filter((m) => m.position < examPosition);
    if (candidates.length === 0) return enr;

    // A module with no authored blocks can never produce a ModuleCompletion
    // row (markComplete only writes one once every block is done), so it must
    // not gate the exam — otherwise the course is permanently unfinishable.
    // This is live reality, not a hypothetical: on production every one of the
    // 7 courses has an empty "Módulo 3 — Contenido técnico", and FREE-8854 has
    // no blocks at all. Requiring those would lock every learner out.
    const blockCounts = await this.moduleBlocks
      .createQueryBuilder('b')
      .select('b.module_id', 'moduleId')
      .addSelect('COUNT(*)', 'count')
      .where('b.module_id IN (:...ids)', { ids: candidates.map((m) => m.id) })
      .groupBy('b.module_id')
      .getRawMany<{ moduleId: string; count: string }>();
    const withBlocks = new Set(
      blockCounts.filter((r) => Number(r.count) > 0).map((r) => r.moduleId),
    );
    const required = candidates.filter((m) => withBlocks.has(m.id));

    // BUG-057: if NONE of the lesson modules has any authored content, the
    // course teaches nothing, so passing its exam must not mint a DC-3. We
    // previously returned success here, which is how FREE-8854 (0 blocks
    // across all 5 modules) and the empty halves of other courses could issue
    // a certificate without the learner completing anything.
    //
    // Failing closed is the only safe side for a legally meaningful
    // certificate: a learner blocked by missing content is an inconvenience,
    // a DC-3 issued for an empty course is a compliance problem for the
    // employer who relies on it. The message says plainly that this is our
    // gap, not the learner's.
    if (required.length === 0) {
      throw new ForbiddenException(
        'Este curso aún no tiene contenido de capacitación cargado, por lo que ' +
          'el examen no puede presentarse todavía. Tu inscripción está guardada. ' +
          'Contacta a Soporte para que se habilite el contenido.',
      );
    }

    const completions = await this.moduleCompletions.find({
      where: { enrollmentId: enr.id },
    });
    const doneIds = new Set(completions.map((c) => c.moduleId));
    const missing = required.filter((m) => !doneIds.has(m.id));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `Debes completar los ${required.length} módulos del curso antes de presentar el examen final. Te faltan ${missing.length}.`,
      );
    }
    return enr;
  }

  // Authenticated: fixed 10-question quiz for a course. `correctIndex` is
  // stripped. BUG-042: this used to be public, so the exam could be fetched
  // and sat by URL without finishing the course. It now requires a login and
  // a fully completed enrollment.
  @UseGuards(AuthGuard('jwt'))
  @Get(':id/quiz')
  async getQuiz(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: any,
  ) {
    const course = await this.courses.findOne({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    const actor = req.user as { userId: string };
    await this.assertExamUnlocked(id, actor.userId);
    return toPublicQuiz(getQuizForCode(course.code));
  }

  // Authenticated: submit answers, get score. Passing (≥90%) sets
  // enrollment.progressPct to 100 which triggers auto-cert issuance.
  @UseGuards(AuthGuard('jwt'))
  @Post(':id/quiz/submit')
  async submitQuiz(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { answers?: Record<string, number> },
    @Req() req: any,
  ) {
    const course = await this.courses.findOne({ where: { id } });
    if (!course) throw new NotFoundException('Course not found');
    const actor = req.user as { userId: string };
    // BUG-042: refuse to score (and therefore to issue a DC-3) unless the
    // learner actually completed the course modules.
    const enrollment = await this.assertExamUnlocked(id, actor.userId);
    const bank = getQuizForCode(course.code);
    const answers = body?.answers ?? {};

    let correct = 0;
    const wrongQuestions: string[] = [];
    for (const q of bank) {
      const chosen = answers[q.id];
      if (typeof chosen === 'number' && chosen === q.correctIndex) {
        correct += 1;
      } else {
        wrongQuestions.push(q.id);
      }
    }
    const total = bank.length || GENERIC_QUIZ.length;
    const score = Math.round((correct / total) * 100);
    const passed = score >= 90;

    if (passed) {
      // assertExamUnlocked() already resolved (and authorised) the enrollment.
      const enr = enrollment;
      if (enr) {
        enr.progressPct = 100;
        enr.status = 'completed';
        enr.completedAt = enr.completedAt ?? new Date();
        await this.enrollments.save(enr);
        // Trigger cert issuance (dedupes internally). Never block the response.
        try {
          await this.certificates.issueForEnrollment(enr.id);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn(`[quiz] cert issue failed for enrollment ${enr.id}:`, (err as Error)?.message ?? err);
        }
      }
    }

    return { score, passed, correct, total, wrongQuestions };
  }

  // Public catalog — no auth. Returns all active courses.
  @Get()
  list() {
    return this.svc.listActive();
  }

  @Get('slug/:slug')
  getBySlug(@Param('slug') slug: string) {
    return this.svc.findBySlug(slug);
  }

  @Get('code/:code')
  getByCode(@Param('code') code: string) {
    return this.svc.findByCode(code);
  }

  // Admin — protected.
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Get('admin/all')
  listAll() {
    return this.svc.listAll();
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Post()
  create(@Body() dto: CreateCourseDto, @Req() req: any) {
    return this.svc.create(dto, req.user);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Patch(':id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateCourseDto, @Req() req: any) {
    return this.svc.update(id, dto, req.user);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: any) {
    return this.svc.remove(id, req.user);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.findOne(id);
  }

  // Public — modules of a course, each with how many interactive blocks it
  // has. `blockCount` lets the player apply the SAME sequential-unlock rule as
  // the server (a module with no blocks can never be completed, so it never
  // gates), instead of guessing and showing a module the API will 403.
  @Get(':id/modules')
  async listModules(@Param('id', new ParseUUIDPipe()) id: string) {
    const modules = await this.svc.listModules(id);
    if (!Array.isArray(modules) || modules.length === 0) return modules;

    const counts = await this.moduleBlocks
      .createQueryBuilder('b')
      .select('b.module_id', 'moduleId')
      .addSelect('COUNT(*)', 'count')
      .where('b.module_id IN (:...ids)', { ids: modules.map((m) => m.id) })
      .groupBy('b.module_id')
      .getRawMany<{ moduleId: string; count: string }>();
    const byId = new Map(counts.map((r) => [r.moduleId, Number(r.count) || 0]));

    return modules.map((m) => ({ ...m, blockCount: byId.get(m.id) ?? 0 }));
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Put(':id/modules')
  upsertModules(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpsertModulesDto,
  ) {
    return this.svc.replaceModules(id, dto);
  }
}
