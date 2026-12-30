import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EnrollmentsService } from './enrollments.service';
import { Role } from '../../common/roles';

function repo() {
  return {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    save: jest.fn().mockImplementation((v: any) => Promise.resolve({ id: 'enr-new', ...v })),
    create: jest.fn().mockImplementation((v: any) => v),
    delete: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
  } as any;
}

/**
 * Repo mock for module_blocks. `setBlockCounts` controls which modules look
 * like they have authored blocks, which is what decides whether a module can
 * gate sequential access.
 */
function blocksRepo() {
  const raw: { moduleId: string; count: string }[] = [];
  const qb: any = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockImplementation(() => Promise.resolve(raw)),
  };
  return {
    ...repo(),
    createQueryBuilder: jest.fn().mockReturnValue(qb),
    setBlockCounts(counts: Record<string, number>) {
      raw.length = 0;
      for (const [moduleId, n] of Object.entries(counts)) {
        raw.push({ moduleId, count: String(n) });
      }
    },
  } as any;
}

function make() {
  const repos = {
    enroll: repo(),
    users: repo(),
    courses: repo(),
    modules: repo(),
    completions: repo(),
    watches: repo(),
    blocks: blocksRepo(),
    blockCompletions: {
      ...repo(),
      createQueryBuilder: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({ max: null }),
      }),
    } as any,
  };
  const certificates = { issueForEnrollment: jest.fn().mockResolvedValue({}) } as any;
  const svc = new EnrollmentsService(
    repos.enroll, repos.users, repos.courses, repos.modules,
    repos.completions, repos.watches, repos.blocks, repos.blockCompletions,
    certificates,
  );
  return { svc, ...repos, certificates };
}

const actor = { userId: 'u-1', email: 'u@x.com', role: Role.EMPLOYEE };

describe('EnrollmentsService', () => {
  it('create with no prior enrollment sets recertificationOf null', async () => {
    const { svc, enroll, courses, users } = make();
    courses.findOne.mockResolvedValue({ id: 'c-1', isPublished: true });
    enroll.find.mockResolvedValue([]);
    users.findOne.mockResolvedValue({ id: 'u-1', companyId: 'co-1' });
    const res: any = await svc.create({ courseId: 'c-1' } as any, actor);
    expect(res.recertificationOf).toBeNull();
    expect(res.status).toBe('active');
  });

  it('create throws Conflict when active enrollment exists', async () => {
    const { svc, enroll, courses } = make();
    courses.findOne.mockResolvedValue({ id: 'c-1', isPublished: true });
    enroll.find.mockResolvedValue([{ id: 'enr-old', status: 'active' }]);
    await expect(svc.create({ courseId: 'c-1' } as any, actor)).rejects.toThrow(ConflictException);
  });

  it('create with completed prior enrollment links recertificationOf', async () => {
    const { svc, enroll, courses, users } = make();
    courses.findOne.mockResolvedValue({ id: 'c-1', isPublished: true });
    enroll.find.mockResolvedValue([{ id: 'enr-old', status: 'completed' }]);
    users.findOne.mockResolvedValue({ id: 'u-1', companyId: 'co-1' });
    const res: any = await svc.create({ courseId: 'c-1' } as any, actor);
    expect(res.recertificationOf).toBe('enr-old');
    expect(res.status).toBe('active');
  });

  it('recertify creates a new active row linked to the completed one', async () => {
    const { svc, enroll } = make();
    enroll.findOne
      .mockResolvedValueOnce({ id: 'enr-old', userId: 'u-1', courseId: 'c-1', companyId: null, status: 'completed' })
      .mockResolvedValueOnce(null); // no existing active
    const res: any = await svc.recertify('enr-old', actor);
    expect(res.recertificationOf).toBe('enr-old');
    expect(res.status).toBe('active');
  });

  it('recertify throws BadRequest when enrollment is not completed', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValueOnce({ id: 'enr-old', userId: 'u-1', courseId: 'c-1', status: 'active' });
    await expect(svc.recertify('enr-old', actor)).rejects.toThrow(BadRequestException);
  });

  it('recertify returns existing active recert if one already in progress', async () => {
    const { svc, enroll } = make();
    enroll.findOne
      .mockResolvedValueOnce({ id: 'enr-old', userId: 'u-1', courseId: 'c-1', status: 'completed' })
      .mockResolvedValueOnce({ id: 'enr-active', status: 'active', progressPct: 30, recertificationOf: 'enr-old' });
    const res: any = await svc.recertify('enr-old', actor);
    expect(res.id).toBe('enr-active');
  });

  it('recertify NotFound when enrollment missing', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue(null);
    await expect(svc.recertify('bad', actor)).rejects.toThrow(NotFoundException);
  });

  it('recertify Forbidden when actor is different user', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'enr-1', userId: 'other', courseId: 'c-1', status: 'completed' });
    await expect(svc.recertify('enr-1', actor)).rejects.toThrow(ForbiddenException);
  });

  it('listMine scopes to userId', async () => {
    const { svc, enroll } = make();
    enroll.find.mockResolvedValue([{ id: 'e-1' }]);
    const res = await svc.listMine(actor);
    expect(enroll.find).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u-1' } }));
    expect(res).toHaveLength(1);
  });

  it('list as admin returns all', async () => {
    const { svc, enroll } = make();
    enroll.find.mockResolvedValue([{ id: 'e-1' }]);
    const admin = { userId: 'a', email: 'a@x.com', role: Role.PRINCIPAL_ADMIN };
    const res = await svc.list(admin);
    expect(res).toHaveLength(1);
  });

  it('list as employee falls back to listMine', async () => {
    const { svc, enroll } = make();
    enroll.find.mockResolvedValue([]);
    await svc.list(actor);
    expect(enroll.find).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u-1' } }));
  });

  it('updateProgress bumps and completes triggering issueForEnrollment', async () => {
    const { svc, enroll, certificates } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', status: 'active', progressPct: 50 });
    const res: any = await svc.updateProgress('e-1', { progressPct: 100 } as any, actor);
    expect(res.status).toBe('completed');
    expect(res.completedAt).toBeInstanceOf(Date);
    // fire-and-forget — allow microtask
    await new Promise((r) => setImmediate(r));
    expect(certificates.issueForEnrollment).toHaveBeenCalledWith('e-1');
  });

  it('updateProgress with markCompleted flag completes without hitting 100', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', status: 'active', progressPct: 50 });
    const res: any = await svc.updateProgress('e-1', { progressPct: 60, markCompleted: true } as any, actor);
    expect(res.status).toBe('completed');
    expect(res.progressPct).toBe(100);
  });

  it('updateProgress Forbidden for other users', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'other', status: 'active', progressPct: 0 });
    await expect(svc.updateProgress('e-1', { progressPct: 50 } as any, actor)).rejects.toThrow(ForbiddenException);
  });

  it('updateProgress NotFound', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue(null);
    await expect(svc.updateProgress('bad', { progressPct: 50 } as any, actor)).rejects.toThrow(NotFoundException);
  });

  it('cancel sets status cancelled', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', status: 'active' });
    const res = await svc.cancel('e-1', actor);
    expect(res).toEqual({ id: 'e-1', cancelled: true });
  });

  it('cancel Forbidden for other user', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'other', status: 'active' });
    await expect(svc.cancel('e-1', actor)).rejects.toThrow(ForbiddenException);
  });

  it('completeModule bumps progress and records completion', async () => {
    const { svc, enroll, modules, completions } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1', progressPct: 0 });
    modules.findOne.mockResolvedValue({ id: 'm-1', courseId: 'c-1' });
    completions.findOne.mockResolvedValue(null);
    // 3 modules: m-1 and m-2 are lessons, m-3 is the final exam. Progress is
    // measured over the lessons only, so completing m-1 is 1 of 2 = 50%
    // (BUG-018/BUG-033: this used to divide by all 3 and report 33%).
    modules.find.mockResolvedValue([
      { id: 'm-1', position: 1 },
      { id: 'm-2', position: 2 },
      { id: 'm-3', position: 3 },
    ]);
    completions.find.mockResolvedValue([{ moduleId: 'm-1' }]);
    const res = await svc.completeModule('e-1', 'm-1', actor);
    expect(res.modulesCompleted).toBe(1);
    expect(res.totalModules).toBe(2);
    expect(res.progressPct).toBe(50);
  });

  it('completeModule blocks a later module while an earlier one with blocks is pending', async () => {
    const { svc, enroll, modules, completions, blocks } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1', progressPct: 0 });
    modules.findOne.mockResolvedValue({ id: 'm-2', courseId: 'c-1', position: 2 });
    modules.find.mockResolvedValue([
      { id: 'm-1', position: 1, titleEs: 'Intro' },
      { id: 'm-2', position: 2, titleEs: 'Siguiente' },
    ]);
    completions.find.mockResolvedValue([]); // nothing done yet
    blocks.setBlockCounts({ 'm-1': 3 }); // module 1 has real content
    await expect(svc.completeModule('e-1', 'm-2', actor)).rejects.toThrow(ForbiddenException);
  });

  // The regression that matters: on production every real course ships an
  // empty "Módulo 3". An empty module can never earn a ModuleCompletion row,
  // so gating on it would lock the rest of the course forever.
  it('completeModule ignores an EMPTY earlier module when gating', async () => {
    const { svc, enroll, modules, completions, blocks } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1', progressPct: 40 });
    modules.findOne.mockResolvedValue({ id: 'm-4', courseId: 'c-1', position: 4 });
    modules.find.mockResolvedValue([
      { id: 'm-1', position: 1, titleEs: 'Intro' },
      { id: 'm-2', position: 2, titleEs: 'Dos' },
      { id: 'm-3', position: 3, titleEs: 'Contenido técnico y procedimientos' },
      { id: 'm-4', position: 4, titleEs: 'Cuatro' },
    ]);
    // Learner finished the two modules that have content; m-3 is empty.
    completions.find.mockResolvedValue([{ moduleId: 'm-1' }, { moduleId: 'm-2' }]);
    completions.findOne.mockResolvedValue(null);
    completions.count.mockResolvedValue(3);
    blocks.setBlockCounts({ 'm-1': 2, 'm-2': 5 }); // m-3 absent => no blocks
    const res = await svc.completeModule('e-1', 'm-4', actor);
    expect(res.moduleId).toBe('m-4');
  });

  it('completeModule allows a course whose modules are ALL empty (FREE-8854)', async () => {
    const { svc, enroll, modules, completions, blocks } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1', progressPct: 0 });
    modules.findOne.mockResolvedValue({ id: 'm-5', courseId: 'c-1', position: 5 });
    modules.find.mockResolvedValue([
      { id: 'm-1', position: 1, titleEs: 'Uno' },
      { id: 'm-5', position: 5, titleEs: 'Cinco' },
    ]);
    completions.find.mockResolvedValue([]);
    completions.findOne.mockResolvedValue(null);
    completions.count.mockResolvedValue(1);
    blocks.setBlockCounts({}); // no module has any blocks
    const res = await svc.completeModule('e-1', 'm-5', actor);
    expect(res.moduleId).toBe('m-5');
  });

  it('completeModule lets an already-completed module be re-completed', async () => {
    const { svc, enroll, modules, completions, blocks } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1', progressPct: 50 });
    modules.findOne.mockResolvedValue({ id: 'm-3', courseId: 'c-1', position: 3 });
    completions.find.mockResolvedValue([{ moduleId: 'm-3' }]);
    completions.findOne.mockResolvedValue({ id: 'mc-1' });
    modules.find.mockResolvedValue([{ id: 'm-1', position: 1 }, { id: 'm-3', position: 3 }]);
    completions.count.mockResolvedValue(1);
    blocks.setBlockCounts({ 'm-1': 4 }); // m-1 pending, but m-3 is already done
    const res = await svc.completeModule('e-1', 'm-3', actor);
    expect(res.moduleId).toBe('m-3');
  });

  // BUG-018: the card and "Camino a tu certificado" must share a denominator.
  // The final exam (last module) is excluded from course-content progress, so
  // a 5-module course counts 4 content modules: 4 done => 100%, not 80%.
  it('listMine excludes the final exam from the progress denominator', async () => {
    const { svc, enroll, modules, completions } = make();
    enroll.find.mockResolvedValue([
      { id: 'e-1', userId: 'u-1', courseId: 'c-1', status: 'active', progressPct: 80, enrolledAt: new Date('2026-01-01') },
    ]);
    modules.find.mockResolvedValue([
      { id: 'm-1', position: 1 }, { id: 'm-2', position: 2 },
      { id: 'm-3', position: 3 }, { id: 'm-4', position: 4 },
      { id: 'm-5', position: 5 }, // exam
    ]);
    completions.find.mockResolvedValue([
      { moduleId: 'm-1', completedAt: new Date('2026-02-01') },
      { moduleId: 'm-2', completedAt: new Date('2026-02-02') },
      { moduleId: 'm-3', completedAt: new Date('2026-02-03') },
      { moduleId: 'm-4', completedAt: new Date('2026-02-04') },
    ]);
    const [row] = await svc.listMine(actor);
    expect(row.totalModules).toBe(4);
    expect(row.modulesCompleted).toBe(4);
    expect(row.progressPct).toBe(99); // capped: the exam still has to be passed
    expect(row.lastActivityAt).toBe(new Date('2026-02-04').toISOString());
  });

  it('listMine reports a passed course as 100% with all content done', async () => {
    const { svc, enroll, modules, completions } = make();
    enroll.find.mockResolvedValue([
      { id: 'e-1', userId: 'u-1', courseId: 'c-1', status: 'completed', progressPct: 100, enrolledAt: new Date('2026-01-01') },
    ]);
    modules.find.mockResolvedValue([
      { id: 'm-1', position: 1 }, { id: 'm-2', position: 2 }, { id: 'm-3', position: 3 },
    ]);
    completions.find.mockResolvedValue([]); // no per-module rows (bulk import)
    const [row] = await svc.listMine(actor);
    expect(row.isCompleted).toBe(true);
    expect(row.progressPct).toBe(100);
    expect(row.modulesCompleted).toBe(2);
    expect(row.totalModules).toBe(2);
  });

  it('listMine returns one row per course and exposes the progress alias', async () => {
    const { svc, enroll, modules, completions } = make();
    enroll.find.mockResolvedValue([
      { id: 'e-old', userId: 'u-1', courseId: 'c-1', status: 'completed', progressPct: 100, enrolledAt: new Date('2026-01-01') },
      { id: 'e-new', userId: 'u-1', courseId: 'c-1', status: 'active', progressPct: 0, enrolledAt: new Date('2026-06-01') },
    ]);
    modules.find.mockResolvedValue([{ id: 'm-1', position: 1 }, { id: 'm-2', position: 2 }]);
    completions.find.mockResolvedValue([]);
    const rows = await svc.listMine(actor);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('e-new'); // the active recertification
    expect(rows[0].progress).toBe(rows[0].progressPct);
  });

  it('completeModule NotFound module not in course', async () => {
    const { svc, enroll, modules } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1' });
    modules.findOne.mockResolvedValue(null);
    await expect(svc.completeModule('e-1', 'm-x', actor)).rejects.toThrow(NotFoundException);
  });

  it('bulkAssign admin creates enrollments and returns counts', async () => {
    const { svc, enroll, courses, users } = make();
    courses.findOne.mockResolvedValue({ id: 'c-1', isPublished: true });
    enroll.findOne
      .mockResolvedValueOnce(null) // active check user-1
      .mockResolvedValueOnce(null) // prior check user-1
      .mockResolvedValueOnce(null) // active user-2
      .mockResolvedValueOnce(null); // prior user-2
    users.findOne.mockResolvedValue({ id: 'x', companyId: 'co-1' });
    const admin = { userId: 'a', email: 'a@x.com', role: Role.PRINCIPAL_ADMIN };
    const res = await svc.bulkAssign('c-1', ['u-1', 'u-2'], admin);
    expect(res.assigned).toBe(2);
    expect(res.skipped).toBe(0);
  });

  it('bulkAssign skips users already actively enrolled (idempotent)', async () => {
    const { svc, enroll, courses } = make();
    courses.findOne.mockResolvedValue({ id: 'c-1', isPublished: true });
    enroll.findOne.mockResolvedValue({ id: 'existing', status: 'active' });
    const admin = { userId: 'a', email: 'a@x.com', role: Role.PRINCIPAL_ADMIN };
    const res = await svc.bulkAssign('c-1', ['u-1'], admin);
    expect(res.assigned).toBe(0);
    expect(res.skipped).toBe(1);
  });

  it('bulkAssign empty ids BadRequest', async () => {
    const { svc } = make();
    const admin = { userId: 'a', email: 'a@x.com', role: Role.PRINCIPAL_ADMIN };
    await expect(svc.bulkAssign('c-1', [], admin)).rejects.toThrow(BadRequestException);
  });

  it('bulkAssign Forbidden for employee role', async () => {
    const { svc, courses } = make();
    courses.findOne.mockResolvedValue({ id: 'c-1', isPublished: true });
    await expect(svc.bulkAssign('c-1', ['u-1'], actor)).rejects.toThrow(ForbiddenException);
  });

  it('create NotFound when course missing', async () => {
    const { svc, courses } = make();
    courses.findOne.mockResolvedValue(null);
    await expect(svc.create({ courseId: 'x' } as any, actor)).rejects.toThrow(NotFoundException);
  });

  it('create BadRequest when course unpublished and actor not admin', async () => {
    const { svc, courses } = make();
    courses.findOne.mockResolvedValue({ id: 'c-1', isPublished: false });
    await expect(svc.create({ courseId: 'c-1' } as any, actor)).rejects.toThrow(BadRequestException);
  });

  it('getVideoWatch returns row for owner', async () => {
    const { svc, enroll, watches } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1' });
    watches.findOne.mockResolvedValue({ id: 'w-1' });
    const res = await svc.getVideoWatch('e-1', 'm-1', actor);
    expect(res?.id).toBe('w-1');
  });

  it('getVideoWatch Forbidden for other user', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'other' });
    await expect(svc.getVideoWatch('e-1', 'm-1', actor)).rejects.toThrow(ForbiddenException);
  });

  it('getVideoWatch NotFound when enrollment missing', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue(null);
    await expect(svc.getVideoWatch('bad', 'm-1', actor)).rejects.toThrow(NotFoundException);
  });

  it('reportVideoWatch creates new watch and auto-completes on >= 90%', async () => {
    const { svc, enroll, modules, watches, completions } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1', progressPct: 0 });
    modules.findOne.mockResolvedValue({ id: 'm-1', courseId: 'c-1' });
    watches.findOne.mockResolvedValue(null);
    completions.findOne.mockResolvedValue(null);
    modules.find.mockResolvedValue([
      { id: 'm-1', position: 1 },
      { id: 'm-2', position: 2 },
      { id: 'm-3', position: 3 },
    ]);
    completions.find.mockResolvedValue([{ moduleId: 'm-1' }]);
    const res = await svc.reportVideoWatch(
      'e-1', 'm-1', { positionSec: 95, durationSec: 100 } as any, actor,
    );
    expect(res.autoCompleted).toBe(true);
    expect(res.watchedPct).toBe(95);
    expect(res.progressPct).toBe(50);
  });

  it('reportVideoWatch updates existing without completing when below 90%', async () => {
    const { svc, enroll, modules, watches } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1', progressPct: 0 });
    modules.findOne.mockResolvedValue({ id: 'm-1', courseId: 'c-1' });
    watches.findOne.mockResolvedValue({ enrollmentId: 'e-1', moduleId: 'm-1', positionSec: 10, maxPositionSec: 20, durationSec: 100 });
    const res = await svc.reportVideoWatch(
      'e-1', 'm-1', { positionSec: 50 } as any, actor,
    );
    expect(res.autoCompleted).toBe(false);
    expect(res.maxPositionSec).toBe(50);
  });

  it('reportVideoWatch NotFound when module not part of course', async () => {
    const { svc, enroll, modules } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1', courseId: 'c-1' });
    modules.findOne.mockResolvedValue(null);
    await expect(
      svc.reportVideoWatch('e-1', 'm-x', { positionSec: 1 } as any, actor),
    ).rejects.toThrow(NotFoundException);
  });

  it('listMyCompletions returns completions for owner', async () => {
    const { svc, enroll, completions } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'u-1' });
    completions.find.mockResolvedValue([{ id: 'c-1' }]);
    const res = await svc.listMyCompletions('e-1', actor);
    expect(res).toHaveLength(1);
  });

  it('listMyCompletions Forbidden for other user', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'other' });
    await expect(svc.listMyCompletions('e-1', actor)).rejects.toThrow(ForbiddenException);
  });

  it('completeModule Forbidden for other user', async () => {
    const { svc, enroll } = make();
    enroll.findOne.mockResolvedValue({ id: 'e-1', userId: 'other', courseId: 'c-1' });
    await expect(svc.completeModule('e-1', 'm-1', actor)).rejects.toThrow(ForbiddenException);
  });

  it('list as client with company returns own-company user enrollments', async () => {
    const { svc, enroll, users } = make();
    users.findOne.mockResolvedValue({ id: 'ca', companyId: 'co-1' });
    users.createQueryBuilder = jest.fn(() => ({
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([{ u_id: 'u-1' }, { u_id: 'u-2' }]),
    })) as any;
    enroll.find.mockResolvedValue([{ id: 'e-1' }]);
    const clientActor = { userId: 'ca', email: 'ca@x.com', role: Role.CLIENT_ADMIN };
    const res = await svc.list(clientActor);
    expect(res).toHaveLength(1);
  });

  it('list as client with no company returns []', async () => {
    const { svc, users } = make();
    users.findOne.mockResolvedValue({ id: 'ca', companyId: null });
    const clientActor = { userId: 'ca', email: 'ca@x.com', role: Role.CLIENT_ADMIN };
    expect(await svc.list(clientActor)).toEqual([]);
  });
});
