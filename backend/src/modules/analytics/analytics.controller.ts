import { Controller, Get, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Response } from 'express';
import { AnalyticsService, RequestUser } from './analytics.service';
import { Roles } from '../../common/roles.decorator';
import { RolesGuard } from '../../common/roles.guard';
import { Role } from '../../common/roles';
import {
  formatMxDateTime,
  hasWatchData,
  isBlankCell,
} from '../../common/report-format';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function csvCell(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return formatMxDateTime(v);
  if (typeof v === 'string' && ISO_DATE_RE.test(v)) return formatMxDateTime(v);
  return String(v);
}

/**
 * Serialises rows to CSV. Columns that are empty or zero in every row are
 * dropped, so exports do not ship dead columns like `avgWatchPct` /
 * `totalWatchSec` when nothing has been tracked yet (BUG-050). Emits a UTF-8
 * BOM so Excel on Windows reads the accents correctly.
 */
function toCsv(
  rows: Array<Record<string, unknown>>,
  opts: { dropEmptyColumns?: boolean } = {},
): string {
  if (rows.length === 0) return '';
  let headers = Object.keys(rows[0]);
  if (opts.dropEmptyColumns !== false) {
    headers = headers.filter((h) => rows.some((r) => !isBlankCell(r[h])));
  }
  if (headers.length === 0) return '';
  const esc = (v: unknown) => {
    const s = csvCell(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => esc(r[h])).join(',')),
  ].join('\r\n');
  return `\uFEFF${body}`;
}

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly svc: AnalyticsService) {}

  // Lightweight summary used by dashboards. Any authenticated role can call.
  @Get('summary')
  async summary(@Req() req: any) {
    const user = req.user as RequestUser;
    try {
      const [o, recentActivity] = await Promise.all([
        this.svc.overview(user),
        this.svc.recentActivity(user).catch(() => []),
      ]);
      return {
        totalUsers: o.users ?? 0,
        totalCourses: o.courses ?? 0,
        totalCertificates: o.certificates ?? 0,
        totalEnrollments: o.enrollments ?? 0,
        complianceRate:
          o.enrollments > 0
            ? Math.round(((o.completions ?? 0) / o.enrollments) * 100)
            : 0,
        recentActivity,
      };
    } catch {
      return {
        totalUsers: 0,
        totalCourses: 0,
        totalCertificates: 0,
        totalEnrollments: 0,
        complianceRate: 0,
        recentActivity: [],
      };
    }
  }

  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT, Role.CLIENT_ADMIN, Role.SUBCONTRACTOR)
  @Get('overview')
  overview(@Req() req: any) {
    return this.svc.overview(req.user as RequestUser);
  }

  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT, Role.CLIENT_ADMIN, Role.SUBCONTRACTOR)
  @Get('courses')
  courses(@Req() req: any) {
    return this.svc.courses(req.user as RequestUser);
  }

  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT, Role.CLIENT_ADMIN, Role.SUBCONTRACTOR)
  @Get('learners')
  learners(@Req() req: any) {
    return this.svc.learners(req.user as RequestUser);
  }

  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT_ADMIN, Role.VENDEDOR)
  @Get('sales-by-month')
  salesByMonth(@Req() req: any) {
    return this.svc.salesByMonth(req.user as RequestUser);
  }

  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT, Role.CLIENT_ADMIN, Role.SUBCONTRACTOR)
  @Get('overview.csv')
  async overviewCsv(@Req() req: any, @Res() res: Response) {
    const d = await this.svc.overview(req.user as RequestUser);
    const rows: Array<Record<string, unknown>> = [
      { Métrica: 'Usuarios', Valor: d.users },
      { Métrica: 'Cursos publicados', Valor: d.courses },
      { Métrica: 'Inscripciones', Valor: d.enrollments },
      { Métrica: 'Cursos completados', Valor: d.completions },
      { Métrica: 'Certificados vigentes emitidos', Valor: d.certificates },
      { Métrica: 'Ingresos (MXN)', Valor: d.revenueMxn },
    ];
    // Revoked certificates are shown on their own line so the valid total is
    // never confused with the number of certificates ever issued (BUG-052).
    if (d.revokedCertificates > 0) {
      rows.push({
        Métrica: 'Certificados revocados',
        Valor: d.revokedCertificates,
      });
    }
    if (d.passRate != null) {
      rows.push({ Métrica: 'Tasa de aprobación (%)', Valor: d.passRate });
    }
    // No video tracking on this account means no video line at all: a row
    // reading "Sin datos" is noise the client cannot act on (BUG-050).
    if (hasWatchData({ overviewAvgWatchPct: d.avgWatchPct })) {
      rows.push({ Métrica: 'Promedio visto (%)', Valor: d.avgWatchPct });
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="resumen.csv"');
    // Keep every metric row even when a value is 0 — a zero is meaningful here.
    res.send(toCsv(rows, { dropEmptyColumns: false }));
  }

  // Internal UUIDs are dropped and headers are Spanish: these files go to the
  // client, not to developers (BUG-050).
  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT, Role.CLIENT_ADMIN, Role.SUBCONTRACTOR)
  @Get('courses.csv')
  async coursesCsv(@Req() req: any, @Res() res: Response) {
    const rows = await this.svc.courses(req.user as RequestUser);
    const out = rows.map((r) => ({
      Curso: r.title,
      Clave: r.slug,
      'Referencia NOM': r.nomReference ?? '',
      Inscripciones: r.enrollments,
      Completados: r.completions,
      'Tasa de finalización (%)': r.completionRate,
      'Promedio de evaluación': r.avgQuizScore ?? '',
      'Promedio visto (%)': r.avgWatchPct ?? '',
    }));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cursos.csv"');
    res.send(toCsv(out as any));
  }

  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT, Role.CLIENT_ADMIN, Role.SUBCONTRACTOR)
  @Get('learners.csv')
  async learnersCsv(@Req() req: any, @Res() res: Response) {
    const rows = await this.svc.learners(req.user as RequestUser);
    const out = rows.map((r) => ({
      Alumno: r.fullName,
      Correo: r.email,
      Empresa: r.companyName ?? '',
      Inscripciones: r.enrollments,
      Completados: r.completions,
      // Valid certificates only. Revoked ones get their own column, which
      // `toCsv` drops when nobody has any (BUG-052).
      'Certificados vigentes': r.certificates,
      'Certificados revocados': r.revokedCertificates,
      'Tiempo de video (min)': Math.round((r.totalWatchSec ?? 0) / 60),
      'Última actividad': r.lastActivityAt ?? '',
    }));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="alumnos.csv"');
    res.send(toCsv(out as any));
  }

  @Roles(Role.PRINCIPAL_ADMIN, Role.CLIENT, Role.CLIENT_ADMIN, Role.SUBCONTRACTOR)
  @Get('report.pdf')
  async reportPdf(@Req() req: any, @Res() res: Response) {
    const user = req.user as RequestUser;
    const [overview, courses, learners] = await Promise.all([
      this.svc.overview(user),
      this.svc.courses(user),
      this.svc.learners(user),
    ]);
    const scopeLabel = user.role === Role.PRINCIPAL_ADMIN
      ? 'Ámbito: toda la plataforma'
      : 'Ámbito: mi empresa + subcontratistas';
    // Video columns only appear when something was actually tracked (BUG-050).
    const showWatch = hasWatchData({
      overviewAvgWatchPct: overview.avgWatchPct,
      courseAvgWatchPcts: courses.map((c) => c.avgWatchPct),
      learnerWatchSecs: learners.map((l) => l.totalWatchSec),
    });
    const { renderAnalyticsPdf } = await import('./pdf');
    const stream = renderAnalyticsPdf({
      overview,
      courses,
      learners,
      scopeLabel,
      showWatch,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="reporte-procheck.pdf"');
    stream.pipe(res);
  }
}
