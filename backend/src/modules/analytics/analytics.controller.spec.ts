import { AnalyticsController } from './analytics.controller';
import { Role } from '../../common/roles';
import type { CourseStats, LearnerStats, OverviewStats } from './analytics.service';

const admin = { user: { userId: 'a', email: 'a@x.com', role: Role.PRINCIPAL_ADMIN } };

function makeRes() {
  const res: any = { headers: {} as Record<string, string>, body: '' };
  res.setHeader = (k: string, v: string) => {
    res.headers[k] = v;
  };
  res.send = (b: string) => {
    res.body = b;
  };
  return res;
}

const baseOverview: OverviewStats = {
  users: 3,
  courses: 7,
  enrollments: 9,
  completions: 9,
  certificates: 7,
  revokedCertificates: 2,
  revenueMxn: 1000,
  passRate: 80,
  avgWatchPct: null,
};

const learner = (over: Partial<LearnerStats> = {}): LearnerStats => ({
  userId: 'u-1',
  email: 'e@x.com',
  fullName: 'Principal Admin',
  companyId: null,
  companyName: 'Constructora Demo SA de CV',
  enrollments: 2,
  completions: 2,
  certificates: 1,
  revokedCertificates: 0,
  totalWatchSec: 0,
  lastActivityAt: null,
  ...over,
});

const course = (over: Partial<CourseStats> = {}): CourseStats => ({
  courseId: 'c-1',
  slug: 'nom-035',
  title: 'NOM-035',
  nomReference: 'NOM-035-STPS-2018',
  enrollments: 4,
  completions: 2,
  completionRate: 50,
  avgQuizScore: 83,
  avgWatchPct: null,
  ...over,
});

function makeSvc(over: Partial<Record<string, unknown>> = {}) {
  return {
    overview: jest.fn().mockResolvedValue(baseOverview),
    courses: jest.fn().mockResolvedValue([course()]),
    learners: jest.fn().mockResolvedValue([learner()]),
    ...over,
  } as any;
}

describe('resumen.csv (BUG-050 / BUG-052)', () => {
  it('omits the video row entirely when nothing was tracked', async () => {
    const res = makeRes();
    await new AnalyticsController(makeSvc()).overviewCsv(admin, res);
    expect(res.body).not.toContain('Promedio visto');
    // and never ships the placeholder the client complained about
    expect(res.body).not.toContain('Sin datos');
  });

  it('shows the video row once there is watch data', async () => {
    const svc = makeSvc({
      overview: jest.fn().mockResolvedValue({ ...baseOverview, avgWatchPct: 65 }),
    });
    const res = makeRes();
    await new AnalyticsController(svc).overviewCsv(admin, res);
    expect(res.body).toContain('Promedio visto (%),65');
  });

  it('omits the pass-rate row rather than writing "Sin datos"', async () => {
    const svc = makeSvc({
      overview: jest.fn().mockResolvedValue({ ...baseOverview, passRate: null }),
    });
    const res = makeRes();
    await new AnalyticsController(svc).overviewCsv(admin, res);
    expect(res.body).not.toContain('Tasa de aprobación');
    expect(res.body).not.toContain('Sin datos');
  });

  it('keeps meaningful zeros, which must not be dropped as empty', async () => {
    const svc = makeSvc({
      overview: jest
        .fn()
        .mockResolvedValue({ ...baseOverview, enrollments: 0, revenueMxn: 0 }),
    });
    const res = makeRes();
    await new AnalyticsController(svc).overviewCsv(admin, res);
    expect(res.body).toContain('Inscripciones,0');
    expect(res.body).toContain('Ingresos (MXN),0');
  });

  it('reports valid certificates and revoked ones on separate lines', async () => {
    const res = makeRes();
    await new AnalyticsController(makeSvc()).overviewCsv(admin, res);
    expect(res.body).toContain('Certificados vigentes emitidos,7');
    expect(res.body).toContain('Certificados revocados,2');
  });

  it('hides the revoked line when nothing was revoked', async () => {
    const svc = makeSvc({
      overview: jest
        .fn()
        .mockResolvedValue({ ...baseOverview, revokedCertificates: 0 }),
    });
    const res = makeRes();
    await new AnalyticsController(svc).overviewCsv(admin, res);
    expect(res.body).not.toContain('Certificados revocados');
  });
});

describe('alumnos.csv (BUG-050 / BUG-052)', () => {
  it('drops the all-zero video column', async () => {
    const res = makeRes();
    await new AnalyticsController(makeSvc()).learnersCsv(admin, res);
    const header = res.body.split('\r\n')[0];
    expect(header).not.toContain('Tiempo de video');
  });

  it('keeps the video column when someone has watch time', async () => {
    const svc = makeSvc({
      learners: jest
        .fn()
        .mockResolvedValue([learner(), learner({ totalWatchSec: 3600 })]),
    });
    const res = makeRes();
    await new AnalyticsController(svc).learnersCsv(admin, res);
    expect(res.body.split('\r\n')[0]).toContain('Tiempo de video (min)');
  });

  it('counts valid certificates only and hides an all-zero revoked column', async () => {
    const res = makeRes();
    await new AnalyticsController(makeSvc()).learnersCsv(admin, res);
    const header = res.body.split('\r\n')[0];
    expect(header).toContain('Certificados vigentes');
    expect(header).not.toContain('Certificados revocados');
  });

  it('shows the revoked column when a certificate was revoked', async () => {
    const svc = makeSvc({
      learners: jest.fn().mockResolvedValue([learner({ revokedCertificates: 1 })]),
    });
    const res = makeRes();
    await new AnalyticsController(svc).learnersCsv(admin, res);
    expect(res.body.split('\r\n')[0]).toContain('Certificados revocados');
  });

  it('writes dates in Mexico City time, not UTC (BUG-048)', async () => {
    const svc = makeSvc({
      learners: jest
        .fn()
        .mockResolvedValue([learner({ lastActivityAt: '2026-12-19T08:05:00Z' })]),
    });
    const res = makeRes();
    await new AnalyticsController(svc).learnersCsv(admin, res);
    expect(res.body).toContain('2026-12-19 02:05');
  });

  it('never leaks the internal record id', async () => {
    const res = makeRes();
    await new AnalyticsController(makeSvc()).learnersCsv(admin, res);
    expect(res.body).not.toContain('u-1');
  });
});

describe('cursos.csv (BUG-050)', () => {
  it('drops the video column when no course has watch data', async () => {
    const res = makeRes();
    await new AnalyticsController(makeSvc()).coursesCsv(admin, res);
    const header = res.body.split('\r\n')[0];
    expect(header).not.toContain('Promedio visto');
    expect(res.body).not.toContain('Sin datos');
  });

  it('keeps the video column when a course has watch data', async () => {
    const svc = makeSvc({
      courses: jest.fn().mockResolvedValue([course(), course({ avgWatchPct: 65 })]),
    });
    const res = makeRes();
    await new AnalyticsController(svc).coursesCsv(admin, res);
    expect(res.body.split('\r\n')[0]).toContain('Promedio visto (%)');
  });

  it('never leaks the internal record id', async () => {
    const res = makeRes();
    await new AnalyticsController(makeSvc()).coursesCsv(admin, res);
    expect(res.body).not.toContain('c-1');
  });
});

describe('reporte-procheck.pdf (BUG-050 / BUG-053)', () => {
  /**
   * Collects every string the renderer writes. The PDF content stream is
   * compressed, so asserting on the output bytes silently passes; spying on
   * `doc.text` is what actually proves a label was or was not emitted.
   */
  async function renderedText(data: {
    overview?: Partial<OverviewStats>;
    courses?: CourseStats[];
    learners?: LearnerStats[];
    showWatch?: boolean;
  }): Promise<string> {
    const written: string[] = [];
    const PDFDocument = (await import('pdfkit')).default;
    const spy = jest
      .spyOn(PDFDocument.prototype as any, 'text')
      .mockImplementation(function (this: any, t: unknown, ...rest: unknown[]) {
        written.push(String(t));
        return this;
      });
    try {
      const { renderAnalyticsPdf } = await import('./pdf');
      const stream = renderAnalyticsPdf({
        overview: { ...baseOverview, ...(data.overview ?? {}) },
        courses: data.courses ?? [course()],
        learners: data.learners ?? [learner()],
        scopeLabel: 'Ámbito: toda la plataforma',
        showWatch: data.showWatch,
      });
      await new Promise<void>((resolve, reject) => {
        stream.on('data', () => undefined);
        stream.on('end', () => resolve());
        stream.on('error', reject);
      });
    } finally {
      spy.mockRestore();
    }
    return written.join('\n');
  }

  it('leaves out the video card and columns when nothing was tracked', async () => {
    const pdf = await renderedText({ showWatch: false });
    expect(pdf).not.toContain('Video visto');
    expect(pdf).not.toContain('VIDEO PROM');
    expect(pdf).not.toContain('VISTO');
  });

  it('includes them once there is watch data', async () => {
    const pdf = await renderedText({
      overview: { avgWatchPct: 65 },
      courses: [course({ avgWatchPct: 65 })],
      learners: [learner({ totalWatchSec: 3600 })],
      showWatch: true,
    });
    expect(pdf).toContain('Video visto (prom.)');
    expect(pdf).toContain('VIDEO PROM.');
    expect(pdf).toContain('VISTO');
  });

  it('labels the certificate card as valid-only and shows revoked apart', async () => {
    const pdf = await renderedText({});
    expect(pdf).toContain('Certificados vigentes');
    expect(pdf).toContain('Certificados revocados');
    expect(pdf).toContain('7');
    expect(pdf).toContain('2');
  });

  it('hides the revoked card when nothing was revoked', async () => {
    const pdf = await renderedText({ overview: { revokedCertificates: 0 } });
    expect(pdf).toContain('Certificados vigentes');
    expect(pdf).not.toContain('Certificados revocados');
  });

  it('hides the all-zero revoked column in the learners table', async () => {
    const pdf = await renderedText({ learners: [learner()] });
    expect(pdf).not.toContain('CERT. REVOCADOS');
  });

  it('shows the revoked column when a learner had one revoked', async () => {
    const pdf = await renderedText({
      learners: [learner({ revokedCertificates: 1 })],
    });
    expect(pdf).toContain('CERT. REVOCADOS');
  });

  it('stamps the generation time in Mexico City time, not UTC', async () => {
    // 18:44 UTC must print as 12:44, the hour on the client's clock.
    jest.useFakeTimers().setSystemTime(new Date('2026-12-24T18:44:00Z'));
    try {
      const pdf = await renderedText({});
      expect(pdf).toContain('24 de diciembre de 2026');
      expect(pdf).toContain('12:44');
      expect(pdf).not.toContain('18:44');
    } finally {
      jest.useRealTimers();
    }
  });
});
