import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Company } from './company.entity';
import { CreateCompanyDto } from './dto/create-company.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { Role } from '../../common/roles';
import { User } from '../users/user.entity';
import { Enrollment } from '../enrollments/enrollment.entity';
import { Certificate } from '../certificates/certificate.entity';
import { AuditService } from '../audit/audit.service';

export interface RequestUser {
  userId: string;
  email: string;
  role: Role;
}

@Injectable()
export class CompaniesService {
  constructor(
    @InjectRepository(Company) private readonly repo: Repository<Company>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Enrollment) private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(Certificate) private readonly certificates: Repository<Certificate>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  private auditFor(action: string, entityId: string, actor: RequestUser, metadata?: Record<string, unknown>) {
    return this.audit.record({
      actorId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action,
      entityType: 'company',
      entityId,
      metadata: metadata ?? null,
    });
  }

  private async loadActingUser(userId: string) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new ForbiddenException('No pudimos verificar tu cuenta. Vuelve a iniciar sesión.');
    return user;
  }

  async create(dto: CreateCompanyDto, actor: RequestUser): Promise<Company> {
    // Principal Admin: create any company.
    // Client Admin: may create subcontractors only, linked to their own company.
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      if (dto.type === 'subcontractor' && !dto.parentCompanyId) {
        throw new BadRequestException('Para registrar un subcontratista debes indicar la empresa cliente a la que pertenece.');
      }
    } else if (actor.role === Role.CLIENT_ADMIN || actor.role === Role.CLIENT) {
      if (dto.type !== 'subcontractor') {
        throw new ForbiddenException('Solo el administrador principal puede dar de alta empresas cliente.');
      }
      const acting = await this.loadActingUser(actor.userId);
      if (!acting.companyId) throw new ForbiddenException('Tu cuenta no está asociada a ninguna empresa. Contacta al administrador.');
      dto.parentCompanyId = acting.companyId;
    } else {
      throw new ForbiddenException('Tu rol no tiene permiso para realizar esta acción.');
    }

    if (dto.parentCompanyId) {
      const parent = await this.repo.findOne({ where: { id: dto.parentCompanyId } });
      if (!parent) throw new BadRequestException('No encontramos la empresa cliente seleccionada. Actualiza la página e inténtalo de nuevo.');
      if (parent.type !== 'client') throw new BadRequestException('Un subcontratista solo puede asociarse a una empresa cliente.');
    }

    const entity = this.repo.create({ ...dto, status: 'active', isActive: true });
    const saved = await this.repo.save(entity);
    this.auditFor('company.create', saved.id, actor, {
      legalName: saved.legalName, type: saved.type, parentCompanyId: saved.parentCompanyId,
    });
    return saved;
  }

  /**
   * Team roster. Returns compliance counters and real last activity inline so
   * the Team screen renders from a single request instead of one compliance
   * call per member (19 requests on the admin roster — BUG-023), and carries
   * the company type so the "Empleados directos" / "Subcontratistas" tabs can
   * actually filter (BUG-034).
   */
  async myMembers(actor: RequestUser) {
    const acting = await this.loadActingUser(actor.userId);
    // Principal admin sees every user across the platform; scoped admins see
    // their own company plus its subcontractor companies.
    let scopeSql = '';
    const params: unknown[] = [];
    if (actor.role !== Role.PRINCIPAL_ADMIN) {
      if (!acting.companyId) return [];
      scopeSql = `WHERE (u.company_id = $1 OR co.parent_company_id = $1)`;
      params.push(acting.companyId);
    }

    const rows = await this.ds.query(
      `SELECT
         u.id,
         u.email,
         u.first_name  AS first_name,
         u.last_name   AS last_name,
         u.role_code   AS role_code,
         u.is_active   AS is_active,
         u.created_at  AS created_at,
         u.company_id  AS company_id,
         co.legal_name AS company_name,
         co.type       AS company_type,
         (SELECT COUNT(*)::int FROM enrollments e WHERE e.user_id = u.id) AS courses_enrolled,
         (SELECT COUNT(*)::int FROM enrollments e
           WHERE e.user_id = u.id AND e.status = 'completed') AS courses_completed,
         (SELECT COUNT(*)::int FROM certificates ct
           WHERE ct.user_id = u.id AND ct.revoked_at IS NULL
             AND (ct.expires_at IS NULL OR ct.expires_at > now())) AS certificates_active,
         (SELECT COUNT(*)::int FROM certificates ct
           WHERE ct.user_id = u.id
             AND (ct.revoked_at IS NOT NULL
                  OR (ct.expires_at IS NOT NULL AND ct.expires_at <= now()))) AS certificates_expired,
         GREATEST(
           u.last_login_at,
           (SELECT MAX(e.enrolled_at) FROM enrollments e WHERE e.user_id = u.id),
           (SELECT MAX(e.completed_at) FROM enrollments e WHERE e.user_id = u.id),
           (SELECT MAX(ct.issued_at) FROM certificates ct WHERE ct.user_id = u.id),
           (SELECT MAX(vw.updated_at) FROM video_watch vw
              JOIN enrollments e ON e.id = vw.enrollment_id
             WHERE e.user_id = u.id)
         ) AS last_activity_at
       FROM users u
       LEFT JOIN companies co ON co.id = u.company_id
       ${scopeSql}
       ORDER BY u.created_at ASC`,
      params,
    );

    return rows.map((r: any) => {
      const enrolled: number = r.courses_enrolled ?? 0;
      const completed: number = r.courses_completed ?? 0;
      return {
        id: r.id,
        email: r.email,
        firstName: r.first_name,
        lastName: r.last_name,
        roleCode: r.role_code,
        isActive: r.is_active,
        createdAt: r.created_at,
        companyId: r.company_id ?? null,
        companyName: r.company_name ?? null,
        // 'client' = direct employee of the account, 'subcontractor' = external.
        companyType: (r.company_type as string | null) ?? null,
        lastActivityAt: r.last_activity_at ?? null,
        compliance: {
          coursesEnrolled: enrolled,
          coursesCompleted: completed,
          certificatesActive: r.certificates_active ?? 0,
          certificatesExpired: r.certificates_expired ?? 0,
          avgScore: null as number | null,
          complianceRate:
            enrolled > 0 ? Number((completed / enrolled).toFixed(4)) : null,
        },
      };
    });
  }

  /**
   * Per-member compliance summary. Caller must be able to read the target user
   * (same company, or principal admin).
   *
   * Note: `finalScore` / `pricePaidMxn` columns do not yet exist on the
   * enrollment entity — `avgScore` is intentionally returned as `null` here
   * until that column is added. Flagged for a follow-up migration.
   */
  async memberCompliance(memberId: string, actor: RequestUser) {
    const target = await this.users.findOne({ where: { id: memberId } });
    if (!target) throw new NotFoundException('No encontramos a este integrante del equipo.');

    // Scope check.
    if (actor.role !== Role.PRINCIPAL_ADMIN) {
      const acting = await this.loadActingUser(actor.userId);
      if (!acting.companyId || acting.companyId !== target.companyId) {
        throw new ForbiddenException('No tienes permiso para ver a este integrante.');
      }
    }

    const [coursesEnrolled, coursesCompleted, certRows] = await Promise.all([
      this.enrollments.count({ where: { userId: memberId } }),
      this.enrollments.count({ where: { userId: memberId, status: 'completed' } }),
      this.certificates.find({ where: { userId: memberId } }),
    ]);

    const now = new Date();
    let certificatesActive = 0;
    let certificatesExpired = 0;
    for (const c of certRows) {
      const revoked = !!c.revokedAt;
      const expired = c.expiresAt ? c.expiresAt.getTime() <= now.getTime() : false;
      if (!revoked && !expired) certificatesActive++;
      else certificatesExpired++;
    }

    // Compliance = completed courses / assigned courses. Previously this was
    // activeCertificates / assignedCourses, which showed 20% for a member with
    // 2 of 5 courses done (BUG-023) and never matched the "Tasa de
    // cumplimiento" in Reports, which is completions/enrollments (BUG-021).
    const complianceRate =
      coursesEnrolled > 0
        ? Number((coursesCompleted / coursesEnrolled).toFixed(4))
        : null;

    return {
      coursesEnrolled,
      coursesCompleted,
      certificatesActive,
      certificatesExpired,
      avgScore: null as number | null,
      complianceRate,
    };
  }

  async list(actor: RequestUser): Promise<Company[]> {
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      return this.repo.find({ order: { createdAt: 'DESC' } });
    }
    const acting = await this.loadActingUser(actor.userId);
    if (!acting.companyId) return [];

    if (actor.role === Role.CLIENT || actor.role === Role.CLIENT_ADMIN) {
      // Own company + its subcontractors.
      return this.repo.find({
        where: [{ id: acting.companyId }, { parentCompanyId: acting.companyId }],
        order: { createdAt: 'DESC' },
      });
    }
    if (actor.role === Role.SUBCONTRACTOR) {
      return this.repo.find({ where: { id: acting.companyId } });
    }
    return [];
  }

  async findOne(id: string, actor: RequestUser): Promise<Company> {
    const company = await this.repo.findOne({ where: { id } });
    if (!company) throw new NotFoundException('No encontramos esta empresa.');
    await this.assertReadable(company, actor);
    return company;
  }

  async listSubcontractors(clientId: string, actor: RequestUser): Promise<Company[]> {
    const client = await this.repo.findOne({ where: { id: clientId } });
    if (!client) throw new NotFoundException('No encontramos esta empresa.');
    if (client.type !== 'client') throw new BadRequestException('Esta empresa no es una empresa cliente.');
    await this.assertReadable(client, actor);
    return this.repo.find({
      where: { parentCompanyId: clientId },
      order: { createdAt: 'DESC' },
    });
  }

  async update(id: string, dto: UpdateCompanyDto, actor: RequestUser): Promise<Company> {
    const company = await this.repo.findOne({ where: { id } });
    if (!company) throw new NotFoundException('No encontramos esta empresa.');
    await this.assertWritable(company, actor);

    Object.assign(company, dto);
    const saved = await this.repo.save(company);
    this.auditFor('company.update', saved.id, actor, { fields: Object.keys(dto) });
    return saved;
  }

  async remove(id: string, actor: RequestUser): Promise<{ id: string; deleted: true }> {
    if (actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Solo el administrador principal puede eliminar empresas.');
    }
    const company = await this.repo.findOne({ where: { id } });
    if (!company) throw new NotFoundException('No encontramos esta empresa.');
    await this.repo.softRemove(company);
    this.auditFor('company.delete', id, actor, { legalName: company.legalName });
    return { id, deleted: true };
  }

  private async assertReadable(company: Company, actor: RequestUser) {
    if (actor.role === Role.PRINCIPAL_ADMIN) return;
    const acting = await this.loadActingUser(actor.userId);
    if (!acting.companyId) throw new ForbiddenException('Tu cuenta no está asociada a ninguna empresa. Contacta al administrador.');

    // Own company always readable.
    if (company.id === acting.companyId) return;

    // Client + Client Admin can read their subcontractors.
    if (
      (actor.role === Role.CLIENT || actor.role === Role.CLIENT_ADMIN) &&
      company.parentCompanyId === acting.companyId
    ) {
      return;
    }
    throw new ForbiddenException('No tienes permiso para ver esta empresa.');
  }

  private async assertWritable(company: Company, actor: RequestUser) {
    if (actor.role === Role.PRINCIPAL_ADMIN) return;
    const acting = await this.loadActingUser(actor.userId);
    if (!acting.companyId) throw new ForbiddenException('Tu cuenta no está asociada a ninguna empresa. Contacta al administrador.');

    // Client Admin: own company OR its subcontractors.
    if (actor.role === Role.CLIENT_ADMIN) {
      if (company.id === acting.companyId) return;
      if (company.parentCompanyId === acting.companyId) return;
    }
    // Client: own company only.
    if (actor.role === Role.CLIENT && company.id === acting.companyId) return;

    throw new ForbiddenException('No tienes permiso para modificar esta empresa.');
  }
}
