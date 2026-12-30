import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Role } from '../../common/roles';
import {
  REVOKED_CERTIFICATE_SQL,
  VALID_CERTIFICATE_SQL,
} from '../../common/report-format';

export interface RequestUser {
  userId: string;
  email: string;
  role: Role;
}

export interface OverviewStats {
  users: number;
  courses: number;
  enrollments: number;
  completions: number;
  /** Valid certificates only — revoked ones are excluded (BUG-052). */
  certificates: number;
  /** Certificates that were revoked, reported separately rather than netted in. */
  revokedCertificates: number;
  revenueMxn: number;
  passRate: number | null;   // % of quiz attempts that passed
  avgWatchPct: number | null;
}

export interface CourseStats {
  courseId: string;
  slug: string;
  title: string;
  nomReference: string | null;
  enrollments: number;
  completions: number;
  completionRate: number;
  avgQuizScore: number | null;
  avgWatchPct: number | null;
}

export interface LearnerStats {
  userId: string;
  email: string;
  fullName: string;
  companyId: string | null;
  /** Human-readable company name — the CSV shows this, not the UUID. */
  companyName: string | null;
  enrollments: number;
  completions: number;
  /** Certificates that are still valid — revoked ones are excluded (BUG-052). */
  certificates: number;
  /** Certificates this learner had revoked. Reported separately, never netted in. */
  revokedCertificates: number;
  totalWatchSec: number;
  lastActivityAt: string | null;
}

export interface ActivityItem {
  id: string;
  title: string;
  description: string | null;
  at: string;
}

@Injectable()
export class AnalyticsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  private async scopeUserIds(actor: RequestUser): Promise<string[] | null> {
    if (actor.role === Role.PRINCIPAL_ADMIN) return null; // no scope — everyone
    // Client / Client Admin: own company + subcontractor companies.
    const rows = await this.ds.query(
      `SELECT u.id
       FROM users u
       WHERE u.company_id IN (
         SELECT id FROM companies WHERE id = (SELECT company_id FROM users WHERE id = $1)
         UNION
         SELECT id FROM companies WHERE parent_company_id = (SELECT company_id FROM users WHERE id = $1)
       )`,
      [actor.userId],
    );
    return rows.map((r: any) => r.id);
  }

  async overview(actor: RequestUser): Promise<OverviewStats> {
    const userIds = await this.scopeUserIds(actor);
    const userScope = userIds ? `WHERE user_id = ANY($1::uuid[])` : '';
    const params = userIds ? [userIds] : [];

    const [{ users }] = userIds
      ? await this.ds.query(`SELECT COUNT(*)::int AS users FROM users WHERE id = ANY($1::uuid[])`, [userIds])
      : await this.ds.query(`SELECT COUNT(*)::int AS users FROM users`);

    // Only published courses: "Cursos activos" must match what the Store/catalog
    // shows. Counting drafts made Reports say 8 where the catalog showed 7.
    const [{ courses }] = await this.ds.query(
      `SELECT COUNT(*)::int AS courses FROM courses WHERE deleted_at IS NULL AND is_published = true`,
    );

    const [{ enrollments }] = await this.ds.query(
      `SELECT COUNT(*)::int AS enrollments FROM enrollments ${userScope}`,
      params,
    );
    const [{ completions }] = await this.ds.query(
      `SELECT COUNT(*)::int AS completions FROM enrollments ${userScope}${userScope ? ' AND ' : 'WHERE '}status = 'completed'`,
      params,
    );
    // "Certificados emitidos" excludes revoked ones — a revoked certificate is
    // no longer valid evidence of compliance. Shared with every export so the
    // dashboard, the CSVs and the PDF cannot disagree (BUG-052).
    const [{ certificates }] = await this.ds.query(
      `SELECT COUNT(*)::int AS certificates
         FROM certificates
        ${userScope}${userScope ? ' AND ' : 'WHERE '}${VALID_CERTIFICATE_SQL()}`,
      params,
    );
    const [{ revoked_certificates: revokedCertificates }] = await this.ds.query(
      `SELECT COUNT(*)::int AS revoked_certificates
         FROM certificates
        ${userScope}${userScope ? ' AND ' : 'WHERE '}${REVOKED_CERTIFICATE_SQL()}`,
      params,
    );
    const [{ revenue }] = await this.ds.query(
      `SELECT COALESCE(SUM(amount_mxn), 0)::float AS revenue
         FROM payments
         WHERE status = 'paid' ${userScope ? 'AND user_id = ANY($1::uuid[])' : ''}`,
      params,
    );

    // Pass rate — % of attempts that passed.
    const attemptScope = userIds
      ? `WHERE user_id = ANY($1::uuid[])`
      : '';
    const [pr] = await this.ds.query(
      `SELECT
         COUNT(*)::int AS total,
         SUM(CASE WHEN passed THEN 1 ELSE 0 END)::int AS passed
       FROM quiz_attempts ${attemptScope}`,
      params,
    );
    const passRate = pr.total > 0 ? Math.round((pr.passed / pr.total) * 100) : null;

    // Avg watched % of videos.
    const [aw] = await this.ds.query(
      `SELECT AVG(
         CASE WHEN duration_sec > 0
              THEN LEAST(100, ROUND(max_position_sec::numeric / duration_sec::numeric * 100))
              ELSE NULL END
       )::float AS avg_pct
       FROM video_watch
       ${userIds ? 'WHERE enrollment_id IN (SELECT id FROM enrollments WHERE user_id = ANY($1::uuid[]))' : ''}`,
      params,
    );
    const avgWatchPct = aw.avg_pct != null ? Math.round(aw.avg_pct) : null;

    return {
      users,
      courses,
      enrollments,
      completions,
      certificates,
      revokedCertificates,
      revenueMxn: revenue,
      passRate,
      avgWatchPct,
    };
  }

  /**
   * Recent platform activity for the Reports screen: issued and revoked
   * certificates, settled payments and new enrollments, newest first.
   * `recentActivity` used to be hardcoded to `[]`, so the panel always said
   * "Sin actividad reciente" even on a busy month (BUG-021).
   */
  async recentActivity(actor: RequestUser, limit = 12): Promise<ActivityItem[]> {
    const userIds = await this.scopeUserIds(actor);
    const params: unknown[] = userIds ? [userIds] : [];
    const only = (col: string) =>
      userIds ? `AND ${col} = ANY($1::uuid[])` : '';

    const rows = await this.ds.query(
      `(
         SELECT 'cert-' || cert.id::text AS id,
                CASE WHEN cert.revoked_at IS NULL
                     THEN 'Certificado emitido' ELSE 'Certificado revocado' END AS title,
                COALESCE(u.first_name || ' ' || u.last_name, u.email) || ' — ' || c.title_es AS description,
                COALESCE(cert.revoked_at, cert.issued_at) AS at
           FROM certificates cert
           JOIN users u ON u.id = cert.user_id
           JOIN courses c ON c.id = cert.course_id
          WHERE true ${only('cert.user_id')}
       )
       UNION ALL
       (
         SELECT 'pay-' || p.id::text AS id,
                'Pago recibido' AS title,
                COALESCE(u.first_name || ' ' || u.last_name, u.email, 'Sin usuario')
                  || ' — $' || to_char(p.amount_mxn, 'FM999G999G990D00') || ' MXN' AS description,
                COALESCE(p.paid_at, p.created_at) AS at
           FROM payments p
           LEFT JOIN users u ON u.id = p.user_id
          WHERE p.status = 'paid' ${only('p.user_id')}
       )
       UNION ALL
       (
         SELECT 'enr-' || e.id::text AS id,
                'Nueva inscripción' AS title,
                COALESCE(u.first_name || ' ' || u.last_name, u.email) || ' — ' || c.title_es AS description,
                e.enrolled_at AS at
           FROM enrollments e
           JOIN users u ON u.id = e.user_id
           JOIN courses c ON c.id = e.course_id
          WHERE true ${only('e.user_id')}
       )
       ORDER BY at DESC NULLS LAST
       LIMIT ${Math.max(1, Math.min(50, limit))}`,
      params,
    );

    return rows
      .filter((r: any) => r.at != null)
      .map((r: any) => ({
        id: r.id,
        title: r.title,
        description: r.description ?? null,
        at: r.at instanceof Date ? r.at.toISOString() : String(r.at),
      }));
  }

  async courses(actor: RequestUser): Promise<CourseStats[]> {
    const userIds = await this.scopeUserIds(actor);
    const scopedEnrJoin = userIds ? `AND e.user_id = ANY($1::uuid[])` : '';
    const params = userIds ? [userIds] : [];

    const rows = await this.ds.query(
      `SELECT
         c.id AS course_id,
         c.slug,
         c.title_es AS title,
         c.nom_reference,
         COALESCE(SUM(CASE WHEN e.id IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS enrollments,
         COALESCE(SUM(CASE WHEN e.status = 'completed' THEN 1 ELSE 0 END), 0)::int AS completions,
         (
           SELECT AVG(qa.score)::float
             FROM quiz_attempts qa
             JOIN quizzes q ON q.id = qa.quiz_id
            WHERE q.course_id = c.id ${userIds ? 'AND qa.user_id = ANY($1::uuid[])' : ''}
         ) AS avg_quiz_score,
         (
           SELECT AVG(
             CASE WHEN vw.duration_sec > 0
                  THEN LEAST(100, ROUND(vw.max_position_sec::numeric / vw.duration_sec::numeric * 100))
                  ELSE NULL END
           )::float
             FROM video_watch vw
             JOIN course_modules cm ON cm.id = vw.module_id
            WHERE cm.course_id = c.id
              ${userIds ? 'AND vw.enrollment_id IN (SELECT id FROM enrollments WHERE user_id = ANY($1::uuid[]))' : ''}
         ) AS avg_watch_pct
       FROM courses c
       LEFT JOIN enrollments e ON e.course_id = c.id ${scopedEnrJoin}
       WHERE c.deleted_at IS NULL AND c.is_published = true
       GROUP BY c.id
       ORDER BY enrollments DESC, c.created_at DESC`,
      params,
    );

    return rows.map((r: any) => ({
      courseId: r.course_id,
      slug: r.slug,
      title: r.title,
      nomReference: r.nom_reference,
      enrollments: r.enrollments,
      completions: r.completions,
      completionRate: r.enrollments > 0 ? Math.round((r.completions / r.enrollments) * 100) : 0,
      avgQuizScore: r.avg_quiz_score != null ? Math.round(r.avg_quiz_score) : null,
      avgWatchPct: r.avg_watch_pct != null ? Math.round(r.avg_watch_pct) : null,
    }));
  }

  /**
   * Revenue by month for the last 12 calendar months (inclusive of current).
   *
   * Reads `payments` — the same source as `overview().revenueMxn` — so the
   * chart and the Summary CSV can never disagree. The previous version summed
   * `courses.price_mxn` for every enrollment, counting free/assigned
   * enrollments and ignoring whether the payment actually settled, which made
   * a single month exceed the reported total revenue (BUG-049).
   * Chronological ascending.
   */
  async salesByMonth(actor: RequestUser): Promise<Array<{ month: string; total: number; count: number }>> {
    const userIds = await this.scopeUserIds(actor);
    const scope = userIds ? `AND p.user_id = ANY($1::uuid[])` : '';
    const params = userIds ? [userIds] : [];

    const rows = await this.ds.query(
      `WITH months AS (
         SELECT to_char(date_trunc('month', now()) - (n || ' months')::interval, 'YYYY-MM') AS month
         FROM generate_series(0, 11) n
       )
       SELECT
         m.month AS month,
         COALESCE(SUM(p.amount_mxn), 0)::float AS total,
         COUNT(p.id)::int AS count
       FROM months m
       LEFT JOIN payments p
         ON to_char(COALESCE(p.paid_at, p.created_at), 'YYYY-MM') = m.month
         AND p.status = 'paid'
         ${scope}
       GROUP BY m.month
       ORDER BY m.month ASC`,
      params,
    );

    return rows.map((r: any) => ({
      month: r.month,
      total: Number(r.total) || 0,
      count: Number(r.count) || 0,
    }));
  }

  async learners(actor: RequestUser): Promise<LearnerStats[]> {
    const userIds = await this.scopeUserIds(actor);
    const scope = userIds ? `WHERE u.id = ANY($1::uuid[])` : '';
    const params = userIds ? [userIds] : [];

    const rows = await this.ds.query(
      `SELECT
         u.id AS user_id,
         u.email,
         u.first_name || ' ' || u.last_name AS full_name,
         u.company_id,
         co.legal_name AS company_name,
         (SELECT COUNT(*)::int FROM enrollments WHERE user_id = u.id) AS enrollments,
         (SELECT COUNT(*)::int FROM enrollments WHERE user_id = u.id AND status = 'completed') AS completions,
         -- Valid certificates only. This used to count every row, so a learner
         -- whose certificate had been revoked still showed it here while the
         -- dashboard did not (BUG-052).
         (SELECT COUNT(*)::int FROM certificates
           WHERE user_id = u.id AND ${VALID_CERTIFICATE_SQL()}) AS certificates,
         (SELECT COUNT(*)::int FROM certificates
           WHERE user_id = u.id AND ${REVOKED_CERTIFICATE_SQL()}) AS revoked_certificates,
         COALESCE((
           SELECT SUM(vw.max_position_sec)::int
             FROM video_watch vw
             JOIN enrollments e ON e.id = vw.enrollment_id
            WHERE e.user_id = u.id
         ), 0) AS total_watch_sec,
         GREATEST(
           u.last_login_at,
           (SELECT MAX(enrolled_at) FROM enrollments WHERE user_id = u.id),
           (SELECT MAX(updated_at) FROM video_watch vw
             JOIN enrollments e ON e.id = vw.enrollment_id
             WHERE e.user_id = u.id)
         ) AS last_activity_at
       FROM users u
       LEFT JOIN companies co ON co.id = u.company_id
       ${scope}
       ORDER BY last_activity_at DESC NULLS LAST
       LIMIT 200`,
      params,
    );

    return rows.map((r: any) => ({
      userId: r.user_id,
      email: r.email,
      fullName: r.full_name,
      companyId: r.company_id,
      companyName: r.company_name ?? null,
      enrollments: r.enrollments,
      completions: r.completions,
      certificates: r.certificates,
      revokedCertificates: r.revoked_certificates ?? 0,
      totalWatchSec: r.total_watch_sec ?? 0,
      lastActivityAt: r.last_activity_at,
    }));
  }
}
