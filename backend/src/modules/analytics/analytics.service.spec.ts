import { AnalyticsService } from './analytics.service';
import { Role } from '../../common/roles';

function makeDs(rows: any[][]) {
  let call = 0;
  return { query: jest.fn().mockImplementation(() => Promise.resolve(rows[call++] ?? [])) } as any;
}

const admin = { userId: 'admin', email: 'a@x.com', role: Role.PRINCIPAL_ADMIN };
const client = { userId: 'c', email: 'c@x.com', role: Role.CLIENT };

describe('AnalyticsService.overview', () => {
  it('admin overview aggregates all metrics', async () => {
    const ds = makeDs([
      [{ users: 42 }],
      [{ courses: 7 }],
      [{ enrollments: 100 }],
      [{ completions: 60 }],
      [{ certificates: 55 }],
      [{ revoked_certificates: 0 }],
      [{ revenue: 12345.67 }],
      [{ total: 20, passed: 15 }],
      [{ avg_pct: 78.4 }],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.overview(admin);
    expect(res.users).toBe(42);
    expect(res.enrollments).toBe(100);
    expect(res.completions).toBe(60);
    expect(res.certificates).toBe(55);
    expect(res.revenueMxn).toBe(12345.67);
    expect(res.passRate).toBe(75);
    expect(res.avgWatchPct).toBe(78);
  });

  it('overview passRate null when no attempts', async () => {
    const ds = makeDs([
      [{ users: 1 }],
      [{ courses: 1 }],
      [{ enrollments: 0 }],
      [{ completions: 0 }],
      [{ certificates: 0 }],
      [{ revoked_certificates: 0 }],
      [{ revenue: 0 }],
      [{ total: 0, passed: 0 }],
      [{ avg_pct: null }],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.overview(admin);
    expect(res.passRate).toBeNull();
    expect(res.avgWatchPct).toBeNull();
  });

  it('client overview first fetches scoped user ids', async () => {
    const ds = makeDs([
      [{ id: 'u-1' }, { id: 'u-2' }], // scope
      [{ users: 2 }],
      [{ courses: 5 }],
      [{ enrollments: 3 }],
      [{ completions: 1 }],
      [{ certificates: 1 }],
      [{ revoked_certificates: 0 }],
      [{ revenue: 100 }],
      [{ total: 4, passed: 2 }],
      [{ avg_pct: 50 }],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.overview(client);
    expect(res.users).toBe(2);
    expect(res.passRate).toBe(50);
  });
});

describe('AnalyticsService.overview query shape', () => {
  it('counts only published courses and non-revoked certificates', async () => {
    const ds = makeDs([
      [{ users: 1 }],
      [{ courses: 7 }],
      [{ enrollments: 1 }],
      [{ completions: 1 }],
      [{ certificates: 7 }],
      [{ revoked_certificates: 0 }],
      [{ revenue: 0 }],
      [{ total: 0, passed: 0 }],
      [{ avg_pct: null }],
    ]);
    const svc = new AnalyticsService(ds);
    await svc.overview(admin);
    const sql: string[] = ds.query.mock.calls.map((c: any[]) => c[0]);
    expect(sql[1]).toMatch(/is_published = true/);
    expect(sql[4]).toMatch(/revoked_at IS NULL/);
  });
});

describe('AnalyticsService.salesByMonth', () => {
  it('reads settled payments, the same source as total revenue', async () => {
    const ds = makeDs([[{ month: '2026-12', total: 11832, count: 4 }]]);
    const svc = new AnalyticsService(ds);
    const res = await svc.salesByMonth(admin);
    const sql: string = ds.query.mock.calls[0][0];
    expect(sql).toMatch(/FROM months m/);
    expect(sql).toMatch(/LEFT JOIN payments p/);
    expect(sql).toMatch(/p\.status = 'paid'/);
    // Must NOT fall back to catalogue prices per enrollment (BUG-049).
    expect(sql).not.toMatch(/price_mxn/);
    expect(res[0].total).toBe(11832);
  });
});

describe('AnalyticsService.recentActivity', () => {
  it('maps certificates, payments and enrollments newest first', async () => {
    const ds = makeDs([
      [
        {
          id: 'cert-1',
          title: 'Certificado revocado',
          description: 'Ana P — NOM-009',
          at: new Date('2026-12-10T10:00:00Z'),
        },
        {
          id: 'pay-1',
          title: 'Pago recibido',
          description: 'Luis R — $1,500.00 MXN',
          at: '2026-12-09T10:00:00Z',
        },
        { id: 'enr-1', title: 'Nueva inscripción', description: null, at: null },
      ],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.recentActivity(admin);
    // The row with no timestamp is dropped.
    expect(res).toHaveLength(2);
    expect(res[0].title).toBe('Certificado revocado');
    expect(res[0].at).toBe('2026-12-10T10:00:00.000Z');
    expect(res[1].description).toBe('Luis R — $1,500.00 MXN');
  });

  it('returns nothing extra for a scoped client (scope query runs first)', async () => {
    const ds = makeDs([[{ id: 'u-1' }], []]);
    const svc = new AnalyticsService(ds);
    await expect(svc.recentActivity(client)).resolves.toEqual([]);
  });
});

describe('AnalyticsService.learners', () => {
  it('exposes the company name, not only the internal id', async () => {
    const ds = makeDs([
      [
        {
          user_id: 'u-1',
          email: 'e@x.com',
          full_name: 'H X',
          company_id: 'co-1',
          company_name: 'Constructora Demo SA de CV',
          enrollments: 1,
          completions: 1,
          certificates: 1,
          total_watch_sec: 0,
          last_activity_at: '2026-12-16T17:39:14.000Z',
        },
      ],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.learners(admin);
    expect(res[0].companyName).toBe('Constructora Demo SA de CV');
  });
});

describe('AnalyticsService.courses', () => {
  it('returns per-course rows with completion rate', async () => {
    const ds = makeDs([
      [
        {
          course_id: 'c-1',
          slug: 'nom35',
          title: 'NOM-035',
          nom_reference: 'NOM-035',
          enrollments: 10,
          completions: 5,
          avg_quiz_score: 82.5,
          avg_watch_pct: 65.3,
        },
      ],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.courses(admin);
    // Unpublished drafts must not reach the Courses CSV (BUG-050).
    expect(ds.query.mock.calls[0][0]).toMatch(/c\.is_published = true/);
    expect(res).toHaveLength(1);
    expect(res[0].completionRate).toBe(50);
    expect(res[0].avgQuizScore).toBe(83);
    expect(res[0].avgWatchPct).toBe(65);
  });

  it('handles zero enrollments (0% completion, null averages)', async () => {
    const ds = makeDs([
      [
        {
          course_id: 'c-1',
          slug: 's',
          title: 't',
          nom_reference: null,
          enrollments: 0,
          completions: 0,
          avg_quiz_score: null,
          avg_watch_pct: null,
        },
      ],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.courses(admin);
    expect(res[0].completionRate).toBe(0);
    expect(res[0].avgQuizScore).toBeNull();
    expect(res[0].avgWatchPct).toBeNull();
  });
});

describe('AnalyticsService.learners', () => {
  it('returns learner rows with sanitized fields', async () => {
    const ds = makeDs([
      [
        {
          user_id: 'u-1',
          email: 'e@x.com',
          full_name: 'H X',
          company_id: 'co-1',
          enrollments: 3,
          completions: 2,
          certificates: 1,
          total_watch_sec: 3600,
          last_activity_at: '2024-01-01',
        },
      ],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.learners(admin);
    expect(res).toHaveLength(1);
    expect(res[0].userId).toBe('u-1');
    expect(res[0].totalWatchSec).toBe(3600);
  });

  it('scoped call for client fetches ids first', async () => {
    const ds = makeDs([
      [{ id: 'u-1' }], // scope
      [], // learners
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.learners(client);
    expect(res).toEqual([]);
  });
});

describe('AnalyticsService certificate counting (BUG-052)', () => {
  it('learners count only valid certificates and report revoked ones apart', async () => {
    const ds = makeDs([
      [
        {
          user_id: 'u-1',
          email: 'e@x.com',
          full_name: 'Principal Admin',
          company_id: null,
          company_name: null,
          enrollments: 2,
          completions: 2,
          certificates: 1,
          revoked_certificates: 1,
          total_watch_sec: 0,
          last_activity_at: null,
        },
      ],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.learners(admin);
    expect(res[0].certificates).toBe(1);
    expect(res[0].revokedCertificates).toBe(1);
    // The revoked ones must be filtered in SQL, not netted out afterwards.
    const sql: string = ds.query.mock.calls[0][0];
    expect(sql).toMatch(/certificates\s*\n?\s*WHERE user_id = u\.id AND revoked_at IS NULL/);
    expect(sql).toMatch(/revoked_at IS NOT NULL\) AS revoked_certificates/);
  });

  it('overview reports valid and revoked certificates separately', async () => {
    const ds = makeDs([
      [{ users: 1 }],
      [{ courses: 1 }],
      [{ enrollments: 9 }],
      [{ completions: 9 }],
      [{ certificates: 7 }],
      [{ revoked_certificates: 2 }],
      [{ revenue: 0 }],
      [{ total: 0, passed: 0 }],
      [{ avg_pct: null }],
    ]);
    const svc = new AnalyticsService(ds);
    const res = await svc.overview(admin);
    // 9 rows in the table, 2 revoked: the dashboard figure is 7, never 9.
    expect(res.certificates).toBe(7);
    expect(res.revokedCertificates).toBe(2);
  });
});
