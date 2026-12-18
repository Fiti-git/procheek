import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Role } from '../../common/roles';

export interface RequestUser {
  userId: string;
  email: string;
  role: Role;
}

export type SearchEntity = 'course' | 'certificate' | 'member' | 'document';

export interface SearchHit {
  type: SearchEntity;
  id: string;
  /** Primary line, e.g. the course title or the member's name. */
  title: string;
  /** Secondary line: NOM reference, folio, email, category… */
  subtitle: string | null;
  /** Dashboard route this hit opens. */
  href: string;
}

export interface SearchResults {
  query: string;
  courses: SearchHit[];
  certificates: SearchHit[];
  members: SearchHit[];
  documents: SearchHit[];
  total: number;
}

const PER_GROUP = 5;

@Injectable()
export class SearchService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /**
   * Global search for the dashboard top bar. Scoped by role: a principal admin
   * searches the whole platform, a client/client admin searches their own
   * company plus its subcontractors, and everyone else searches only their own
   * records.
   */
  async search(actor: RequestUser, rawQuery: string): Promise<SearchResults> {
    const q = (rawQuery || '').trim();
    const empty: SearchResults = {
      query: q,
      courses: [],
      certificates: [],
      members: [],
      documents: [],
      total: 0,
    };
    if (q.length < 2) return empty;
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;

    const isAdmin = actor.role === Role.PRINCIPAL_ADMIN;
    const isCompanyAdmin =
      actor.role === Role.CLIENT ||
      actor.role === Role.CLIENT_ADMIN ||
      actor.role === Role.SUBCONTRACTOR;

    // User ids this actor may see. null = everyone (principal admin).
    let scopeIds: string[] | null = null;
    if (!isAdmin) {
      if (isCompanyAdmin) {
        const rows = await this.ds.query(
          `SELECT u.id FROM users u
            WHERE u.company_id IN (
              SELECT id FROM companies WHERE id = (SELECT company_id FROM users WHERE id = $1)
              UNION
              SELECT id FROM companies WHERE parent_company_id = (SELECT company_id FROM users WHERE id = $1)
            )`,
          [actor.userId],
        );
        scopeIds = rows.map((r: any) => r.id);
        if (scopeIds!.length === 0) scopeIds = [actor.userId];
      } else {
        scopeIds = [actor.userId];
      }
    }

    const [courseRows, certRows, memberRows, docRows] = await Promise.all([
      // Courses: published catalog is visible to every role.
      this.ds.query(
        `SELECT c.id, c.slug, c.title_es AS title, c.nom_reference
           FROM courses c
          WHERE c.deleted_at IS NULL AND c.is_published = true
            AND (c.title_es ILIKE $1 OR c.nom_reference ILIKE $1 OR c.slug ILIKE $1)
          ORDER BY c.title_es ASC
          LIMIT ${PER_GROUP}`,
        [like],
      ),
      this.ds.query(
        `SELECT ct.id, ct.dc3_folio, ct.revoked_at,
                c.title_es AS course_title,
                COALESCE(u.first_name || ' ' || u.last_name, u.email) AS holder
           FROM certificates ct
           JOIN courses c ON c.id = ct.course_id
           JOIN users u ON u.id = ct.user_id
          WHERE (c.title_es ILIKE $1 OR ct.dc3_folio ILIKE $1 OR c.nom_reference ILIKE $1)
            ${scopeIds ? 'AND ct.user_id = ANY($2::uuid[])' : ''}
          ORDER BY ct.issued_at DESC
          LIMIT ${PER_GROUP}`,
        scopeIds ? [like, scopeIds] : [like],
      ),
      // Members: only roles that manage a team get people results.
      isAdmin || isCompanyAdmin
        ? this.ds.query(
            `SELECT u.id, u.email, u.first_name, u.last_name, u.role_code
               FROM users u
              WHERE (u.first_name ILIKE $1 OR u.last_name ILIKE $1 OR u.email ILIKE $1
                     OR (u.first_name || ' ' || u.last_name) ILIKE $1)
                ${scopeIds ? 'AND u.id = ANY($2::uuid[])' : ''}
              ORDER BY u.first_name ASC
              LIMIT ${PER_GROUP}`,
            scopeIds ? [like, scopeIds] : [like],
          )
        : Promise.resolve([]),
      this.ds.query(
        `SELECT d.id, d.title, d.category, d.nom_reference
           FROM library_documents d
          WHERE d.is_published = true
            AND (d.title ILIKE $1 OR d.nom_reference ILIKE $1)
          ORDER BY d.title ASC
          LIMIT ${PER_GROUP}`,
        [like],
      ),
    ]);

    const courses: SearchHit[] = courseRows.map((r: any) => ({
      type: 'course' as const,
      id: r.id,
      title: r.title,
      subtitle: r.nom_reference ?? null,
      href: `/dashboard/courses/${r.id}`,
    }));

    const certificates: SearchHit[] = certRows.map((r: any) => ({
      type: 'certificate' as const,
      id: r.id,
      title: r.course_title,
      subtitle: [r.holder, r.dc3_folio, r.revoked_at ? 'Revocado' : null]
        .filter(Boolean)
        .join(' · '),
      href: `/dashboard/certificates`,
    }));

    const members: SearchHit[] = memberRows.map((r: any) => ({
      type: 'member' as const,
      id: r.id,
      title:
        [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || r.email,
      subtitle: r.email,
      href: `/dashboard/team`,
    }));

    const documents: SearchHit[] = docRows.map((r: any) => ({
      type: 'document' as const,
      id: r.id,
      title: r.title,
      subtitle: r.nom_reference ?? r.category ?? null,
      href: `/dashboard/library`,
    }));

    return {
      query: q,
      courses,
      certificates,
      members,
      documents,
      total:
        courses.length + certificates.length + members.length + documents.length,
    };
  }
}
