import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { VendorProfile, CommissionRule } from './entities/vendor-profile.entity';
import { SalesLead } from './entities/sales-lead.entity';
import { SalesDeal } from './entities/sales-deal.entity';
import { Commission } from './entities/commission.entity';
import { Appointment } from '../training/entities/appointment.entity';
import { User } from '../users/user.entity';
import { Role } from '../../common/roles';
import { CreateLeadDto } from './dto/create-lead.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { CreateDealDto } from './dto/create-deal.dto';
import { UpdateDealDto } from './dto/update-deal.dto';
import { UpdateCommissionDto } from './dto/update-commission.dto';
import { UpdateVendorProfileDto } from './dto/update-vendor-profile.dto';
import { UpdateAppointmentDto } from '../training/dto/update-appointment.dto';

export interface RequestUser {
  userId: string;
  email: string;
  role: Role;
}

export interface CommissionCalculation {
  pct: number;
  amount: number;
}

/** Role gate on every sales endpoint. Names no roles the user cannot see. */
const NO_SALES_ACCESS =
  'No tienes acceso al módulo de ventas. Si crees que es un error, contacta al administrador.';

/**
 * Shown for every rejected custom formula. It states what is allowed instead of
 * repeating what the user typed, so no expression text or evaluation error can
 * reach the response.
 */
const CUSTOM_FORMULA_HELP =
  'La fórmula personalizada no es válida. Usa solo números, los operadores + - * / % ( ) y las palabras «amount» o «bonus». Por ejemplo: amount * 0.08.';

/**
 * User-facing messages are Spanish and non-technical: the frontend surfaces
 * backend error strings verbatim, so no field names, identifiers, stack text or
 * eval output may appear here. Technical detail goes to the server log instead.
 */
@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    @InjectRepository(VendorProfile) private readonly profiles: Repository<VendorProfile>,
    @InjectRepository(SalesLead) private readonly leads: Repository<SalesLead>,
    @InjectRepository(SalesDeal) private readonly deals: Repository<SalesDeal>,
    @InjectRepository(Commission) private readonly commissions: Repository<Commission>,
    @InjectRepository(Appointment) private readonly appointments: Repository<Appointment>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  // ============================================================
  // Commission calculator
  // ============================================================
  calculateCommission(
    rule: CommissionRule | Record<string, any>,
    amount: number,
    packageName?: string,
    mtdVolume: number = 0,
  ): CommissionCalculation {
    if (!rule || typeof rule !== 'object' || !rule.type) {
      throw new BadRequestException(
        'La regla de comisión no es válida. Revisa la configuración del perfil del vendedor.',
      );
    }
    const r: any = rule;
    switch (r.type) {
      case 'flat': {
        const pct = Number(r.flat_pct ?? 0);
        return { pct, amount: round2((amount * pct) / 100) };
      }
      case 'package_tier': {
        const tiers: Array<{ package: string; pct: number }> = r.package_tiers ?? [];
        const match = tiers.find((t) => t.package === packageName);
        if (!match) {
          throw new BadRequestException(
            'La regla de comisión no tiene un porcentaje definido para este paquete. Agrégalo en la calculadora de comisiones.',
          );
        }
        const pct = Number(match.pct);
        return { pct, amount: round2((amount * pct) / 100) };
      }
      case 'volume_tier': {
        const brackets: Array<{ min: number; max?: number | null; pct: number }> = r.brackets ?? [];
        const total = mtdVolume + amount;
        const match = brackets.find(
          (b) => total >= Number(b.min) && (b.max == null || total <= Number(b.max)),
        );
        if (!match) {
          throw new BadRequestException(
            'La regla de comisión no cubre este monto de venta. Revisa los rangos por volumen en la calculadora de comisiones.',
          );
        }
        const pct = Number(match.pct);
        return { pct, amount: round2((amount * pct) / 100) };
      }
      case 'custom': {
        const expr = String(r.expression ?? '');
        return this.evalCustom(expr, amount);
      }
      default:
        this.logger.warn(`Unknown commission rule type: ${String(r.type)}`);
        throw new BadRequestException(
          'El tipo de regla de comisión no está reconocido. Vuelve a guardar la regla desde la calculadora de comisiones.',
        );
    }
  }

  private evalCustom(expr: string, amount: number): CommissionCalculation {
    // Strip the two allowed identifiers first; what remains must only be
    // digits, whitespace, and the operators + - * / % ( ) . This is stricter
    // than a character class that lumps letters together and lets stray
    // letters like 'a' or 'r' slip through.
    const stripped = expr.replace(/amount|bonus/gi, '');
    const allow = /^[\s0-9+\-*/%().]*$/;
    if (!allow.test(stripped)) {
      throw new BadRequestException(CUSTOM_FORMULA_HELP);
    }
    const tokens = expr.replace(/amount/gi, ' amount ').replace(/bonus/gi, ' bonus ').split(/\s+/);
    for (const t of tokens) {
      if (!t) continue;
      if (/^[0-9]+(\.[0-9]+)?$/.test(t)) continue;
      if (/^[+\-*/%()]+$/.test(t)) continue;
      if (t.toLowerCase() === 'amount' || t.toLowerCase() === 'bonus') continue;
      throw new BadRequestException(CUSTOM_FORMULA_HELP);
    }
    let commissionAmount: number;
    try {
      const fn = new Function('amount', 'bonus', `"use strict"; return (${expr});`);
      commissionAmount = Number(fn(amount, 0));
    } catch (e: any) {
      // The raw evaluation error is developer detail (and can echo the
      // expression back); it stays in the log, never in the response.
      this.logger.warn(
        `Custom commission expression failed to evaluate: ${e?.message ?? e}`,
      );
      throw new BadRequestException(CUSTOM_FORMULA_HELP);
    }
    if (!Number.isFinite(commissionAmount)) {
      throw new BadRequestException(
        'La fórmula no produce un monto válido. Revisa la operación e inténtalo de nuevo.',
      );
    }
    const pct = amount > 0 ? round2((commissionAmount / amount) * 100) : 0;
    return { pct, amount: round2(commissionAmount) };
  }

  previewCommission(rule: Record<string, any>, amount: number, packageName?: string) {
    return this.calculateCommission(rule as CommissionRule, amount, packageName);
  }

  // ============================================================
  // Vendor profile helpers
  // ============================================================
  /**
   * Returns the vendor profile for `userId`, creating a default row if none exists.
   * Vendors provisioned without an explicit profile still need commission
   * calculation to work; the default is a flat 10% rule with a zero quota.
   */
  private async ensureVendorProfile(userId: string): Promise<VendorProfile> {
    const existing = await this.profiles.findOne({ where: { userId } });
    if (existing) return existing;
    const defaults: Partial<VendorProfile> = {
      userId,
      quotaMonthly: 0,
      commissionRule: { type: 'flat', flat_pct: 10 },
      bio: '',
      specialties: [],
      isActive: true,
    };
    return this.profiles.save(this.profiles.create(defaults as VendorProfile));
  }

  // ============================================================
  // Scope helpers
  // ============================================================
  private assertAdmin(actor: RequestUser) {
    if (actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException(
        'No tienes permiso para realizar esta acción. Solo el administrador puede hacerlo.',
      );
    }
  }

  private assertVendedorOrAdmin(actor: RequestUser) {
    if (actor.role !== Role.PRINCIPAL_ADMIN && actor.role !== Role.VENDEDOR) {
      throw new ForbiddenException(NO_SALES_ACCESS);
    }
  }

  // ============================================================
  // Leads
  // ============================================================
  async listLeads(actor: RequestUser) {
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      return this.leads.find({ order: { createdAt: 'DESC' } });
    }
    if (actor.role === Role.VENDEDOR) {
      return this.leads.find({ where: { vendedorId: actor.userId }, order: { createdAt: 'DESC' } });
    }
    throw new ForbiddenException(NO_SALES_ACCESS);
  }

  async createLead(dto: CreateLeadDto, actor: RequestUser) {
    this.assertVendedorOrAdmin(actor);
    let vendedorId = actor.userId;
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      if (!dto.vendedorId) {
        throw new BadRequestException(
          'Selecciona el vendedor al que se asignará este registro.',
        );
      }
      vendedorId = dto.vendedorId;
    }
    const lead = this.leads.create({
      vendedorId,
      companyName: dto.companyName,
      contactName: dto.contactName,
      contactEmail: dto.contactEmail ?? null,
      contactPhone: dto.contactPhone ?? null,
      industry: dto.industry ?? null,
      expectedAmount: dto.expectedAmount ?? null,
      status: (dto.status as any) ?? 'nuevo',
      notes: dto.notes ?? null,
    });
    return this.leads.save(lead);
  }

  async updateLead(id: string, dto: UpdateLeadDto, actor: RequestUser) {
    const lead = await this.leads.findOne({ where: { id } });
    if (!lead) throw new NotFoundException('No encontramos este prospecto. Es posible que haya sido eliminado.');
    if (actor.role !== Role.PRINCIPAL_ADMIN && lead.vendedorId !== actor.userId) {
      throw new ForbiddenException('Solo puedes modificar los prospectos asignados a ti.');
    }
    Object.assign(lead, dto);
    if (
      dto.status &&
      (dto.status === 'cerrado_ganado' || dto.status === 'cerrado_perdido') &&
      !lead.closedAt
    ) {
      lead.closedAt = new Date();
    }
    return this.leads.save(lead);
  }

  async deleteLead(id: string, actor: RequestUser) {
    const lead = await this.leads.findOne({ where: { id } });
    if (!lead) throw new NotFoundException('No encontramos este prospecto. Es posible que haya sido eliminado.');
    if (actor.role !== Role.PRINCIPAL_ADMIN && lead.vendedorId !== actor.userId) {
      throw new ForbiddenException('Solo puedes eliminar los prospectos asignados a ti.');
    }
    await this.leads.delete(id);
    return { id, deleted: true };
  }

  // ============================================================
  // Deals
  // ============================================================
  async listDeals(actor: RequestUser) {
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      return this.deals.find({ order: { closedAt: 'DESC' } });
    }
    if (actor.role === Role.VENDEDOR) {
      return this.deals.find({ where: { vendedorId: actor.userId }, order: { closedAt: 'DESC' } });
    }
    throw new ForbiddenException(NO_SALES_ACCESS);
  }

  async createDeal(dto: CreateDealDto, actor: RequestUser) {
    this.assertVendedorOrAdmin(actor);
    let vendedorId = actor.userId;
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      if (!dto.vendedorId) {
        throw new BadRequestException(
          'Selecciona el vendedor al que se asignará este registro.',
        );
      }
      vendedorId = dto.vendedorId;
    }
    // Auto-create a default vendor profile if the vendedor doesn't have one.
    // Vendors created without an explicit profile row should still be able to
    // register deals; they get a sensible default (flat 10% commission, no quota).
    const profile = await this.ensureVendorProfile(vendedorId);

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const mtdDeals = await this.deals.find({
      where: { vendedorId, closedAt: Between(monthStart, monthEnd) },
    });
    const mtdVolume = mtdDeals.reduce((s, d) => s + Number(d.amount), 0);

    const calc = this.calculateCommission(profile.commissionRule, dto.amount, dto.package, mtdVolume);

    const deal = await this.deals.save(
      this.deals.create({
        vendedorId,
        leadId: dto.leadId ?? null,
        buyerCompanyId: dto.buyerCompanyId ?? null,
        buyerName: dto.buyerName,
        package: dto.package,
        amount: dto.amount,
        commissionPct: calc.pct,
        commissionAmount: calc.amount,
        commissionRuleSnapshot: profile.commissionRule,
        closedAt: now,
      }),
    );

    const periodMonth = `${monthStart.getUTCFullYear()}-${String(monthStart.getUTCMonth() + 1).padStart(2, '0')}-01`;
    await this.commissions.save(
      this.commissions.create({
        vendedorId,
        dealId: deal.id,
        amount: calc.amount,
        status: 'pending',
        periodMonth,
      }),
    );

    // A registered sale closes its lead: move the linked lead to
    // 'cerrado_ganado' so Prospectos and the pipeline KPIs stay in sync.
    if (deal.leadId) {
      await this.markLeadWon(deal.leadId, deal.closedAt);
    }

    return deal;
  }

  /**
   * Moves a lead to 'cerrado_ganado' when a sale is registered against it.
   * Leaves an already-closed lead alone so a manual 'cerrado_perdido' is not
   * silently overwritten by a late deal edit.
   */
  private async markLeadWon(leadId: string, closedAt: Date) {
    const lead = await this.leads.findOne({ where: { id: leadId } });
    if (!lead) return;
    if (lead.status === 'cerrado_ganado' || lead.status === 'cerrado_perdido') return;
    lead.status = 'cerrado_ganado';
    lead.closedAt = lead.closedAt ?? closedAt ?? new Date();
    await this.leads.save(lead);
  }

  async updateDeal(id: string, dto: UpdateDealDto, actor: RequestUser) {
    const deal = await this.deals.findOne({ where: { id } });
    if (!deal) throw new NotFoundException('No encontramos esta venta. Es posible que haya sido eliminada.');
    if (actor.role !== Role.PRINCIPAL_ADMIN && deal.vendedorId !== actor.userId) {
      throw new ForbiddenException('Solo puedes modificar las ventas asignadas a ti.');
    }
    const previousLeadId = deal.leadId;
    if (dto.leadId !== undefined) deal.leadId = dto.leadId;
    if (dto.buyerCompanyId !== undefined) deal.buyerCompanyId = dto.buyerCompanyId;
    if (dto.buyerName !== undefined) deal.buyerName = dto.buyerName;
    if (dto.package !== undefined) deal.package = dto.package;
    if (dto.amount !== undefined) {
      deal.amount = dto.amount;
      // Recalculate commission using stored snapshot rule
      const calc = this.calculateCommission(
        deal.commissionRuleSnapshot,
        dto.amount,
        deal.package,
      );
      deal.commissionPct = calc.pct;
      deal.commissionAmount = calc.amount;
      const c = await this.commissions.findOne({ where: { dealId: deal.id } });
      if (c) {
        c.amount = calc.amount;
        await this.commissions.save(c);
      }
    }
    const saved = await this.deals.save(deal);
    // Newly linking a lead to an existing sale closes that lead too.
    if (saved.leadId && saved.leadId !== previousLeadId) {
      await this.markLeadWon(saved.leadId, saved.closedAt);
    }
    return saved;
  }

  async deleteDeal(id: string, actor: RequestUser) {
    const deal = await this.deals.findOne({ where: { id } });
    if (!deal) throw new NotFoundException('No encontramos esta venta. Es posible que haya sido eliminada.');
    if (actor.role !== Role.PRINCIPAL_ADMIN && deal.vendedorId !== actor.userId) {
      throw new ForbiddenException('Solo puedes eliminar las ventas asignadas a ti.');
    }
    await this.commissions.delete({ dealId: id });
    await this.deals.delete(id);
    return { id, deleted: true };
  }

  // ============================================================
  // Commissions
  // ============================================================
  async listCommissions(
    actor: RequestUser,
    filters: { vendedorId?: string; periodMonth?: string },
  ) {
    const where: any = {};
    if (actor.role === Role.VENDEDOR) {
      where.vendedorId = actor.userId;
    } else if (actor.role === Role.PRINCIPAL_ADMIN) {
      if (filters.vendedorId) where.vendedorId = filters.vendedorId;
    } else {
      throw new ForbiddenException(NO_SALES_ACCESS);
    }
    if (filters.periodMonth) where.periodMonth = filters.periodMonth;
    const rows = await this.commissions.find({ where, order: { createdAt: 'DESC' } });

    // Enrich each row with its deal so the UI can show the client / sale
    // reference instead of a raw internal id.
    const dealIds = Array.from(new Set(rows.map((r) => r.dealId).filter(Boolean)));
    const deals = dealIds.length
      ? await this.deals.find({ where: dealIds.map((id) => ({ id })) })
      : [];
    const byId = new Map(deals.map((d) => [d.id, d]));
    return rows.map((r) => {
      const d = byId.get(r.dealId);
      return {
        ...r,
        deal: d
          ? {
              id: d.id,
              buyerName: d.buyerName,
              package: d.package,
              amount: Number(d.amount),
              closedAt: d.closedAt,
            }
          : null,
      };
    });
  }

  async updateCommission(id: string, dto: UpdateCommissionDto, actor: RequestUser) {
    this.assertAdmin(actor);
    const c = await this.commissions.findOne({ where: { id } });
    if (!c) throw new NotFoundException('No encontramos esta comisión. Es posible que haya sido eliminada.');
    c.status = dto.status;
    if (dto.notes !== undefined) c.notes = dto.notes;
    if (dto.status === 'paid' && !c.paidAt) c.paidAt = new Date();
    return this.commissions.save(c);
  }

  // ============================================================
  // Vendor profiles
  // ============================================================
  async getMyVendorProfile(actor: RequestUser) {
    const profile = await this.profiles.findOne({ where: { userId: actor.userId } });
    if (!profile) {
      return {
        userId: actor.userId,
        quotaMonthly: 0,
        commissionRule: null,
        bio: '',
        specialties: [] as string[],
      };
    }
    return profile;
  }

  async getVendorProfile(userId: string, actor: RequestUser) {
    if (actor.role !== Role.PRINCIPAL_ADMIN && actor.userId !== userId) {
      throw new ForbiddenException('Solo puedes consultar tu propio perfil de vendedor.');
    }
    const profile = await this.ensureVendorProfile(userId);
    return profile;
  }

  /**
   * Admin can change anything. A vendedor can save their own profile, but only
   * the descriptive fields: quota, commission rule and active flag decide what
   * they get paid, so those stay with the admin.
   */
  async updateVendorProfile(userId: string, dto: UpdateVendorProfileDto, actor: RequestUser) {
    const isAdmin = actor.role === Role.PRINCIPAL_ADMIN;
    if (!isAdmin && !(actor.role === Role.VENDEDOR && actor.userId === userId)) {
      throw new ForbiddenException('Solo puedes modificar tu propio perfil de vendedor.');
    }
    const profile = await this.ensureVendorProfile(userId);
    const patch: Partial<VendorProfile> = {};
    if (dto.bio !== undefined) patch.bio = dto.bio;
    if (dto.specialties !== undefined) patch.specialties = dto.specialties;
    if (isAdmin) {
      if (dto.employeeId !== undefined) patch.employeeId = dto.employeeId;
      if (dto.hireDate !== undefined) patch.hireDate = dto.hireDate as any;
      if (dto.quotaMonthly !== undefined) patch.quotaMonthly = dto.quotaMonthly;
      if (dto.commissionRule !== undefined) {
        patch.commissionRule = dto.commissionRule as any;
      }
      if (dto.isActive !== undefined) patch.isActive = dto.isActive;
    }
    Object.assign(profile, patch);
    return this.profiles.save(profile);
  }

  // ============================================================
  // Dashboard
  // ============================================================
  /**
   * KPI summary.
   *
   * A vendedor always sees their own numbers. The principal admin has no deals
   * or leads of their own, so by default they see the aggregate of every
   * vendedor (quota = sum of all vendor quotas); passing `vendedorId` narrows
   * it to a single seller.
   */
  async dashboardSummary(actor: RequestUser, vendedorIdFilter?: string) {
    if (actor.role !== Role.VENDEDOR && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException(NO_SALES_ACCESS);
    }
    // undefined => aggregate across all vendedores (admin, no filter)
    let vendedorId: string | undefined;
    if (actor.role === Role.VENDEDOR) {
      vendedorId = actor.userId;
    } else if (vendedorIdFilter) {
      vendedorId = vendedorIdFilter;
    }

    const scope = <T extends Record<string, any>>(extra: T) =>
      (vendedorId ? { vendedorId, ...extra } : extra) as any;

    let quotaMtd = 0;
    if (vendedorId) {
      const profile = await this.profiles.findOne({ where: { userId: vendedorId } });
      quotaMtd = Number(profile?.quotaMonthly ?? 0);
    } else {
      const allProfiles = await this.profiles.find({ where: { isActive: true } });
      quotaMtd = allProfiles.reduce((s, p) => s + Number(p.quotaMonthly ?? 0), 0);
    }

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

    const dealsMtd = await this.deals.find({
      where: scope({ closedAt: Between(monthStart, monthEnd) }),
    });
    const soldMtd = dealsMtd.reduce((s, d) => s + Number(d.amount), 0);

    const activeLeads = await this.leads.find({
      where: [
        scope({ status: 'nuevo' }),
        scope({ status: 'contactado' }),
        scope({ status: 'propuesta' }),
      ],
    });
    const pipelineValue = activeLeads.reduce((s, l) => s + Number(l.expectedAmount ?? 0), 0);

    const pendingCommissions = await this.commissions.find({
      where: [scope({ status: 'pending' }), scope({ status: 'approved' })],
    });
    const commissionPending = pendingCommissions.reduce((s, c) => s + Number(c.amount), 0);

    const paidCommissions = await this.commissions.find({
      where: scope({ status: 'paid' }),
    });
    const commissionPaidYtd = paidCommissions
      .filter((c) => c.paidAt && c.paidAt >= yearStart)
      .reduce((s, c) => s + Number(c.amount), 0);

    return {
      scope: vendedorId ? 'vendedor' : 'all',
      vendedor_id: vendedorId ?? null,
      quota_mtd: round2(quotaMtd),
      sold_mtd: round2(soldMtd),
      pipeline_value: round2(pipelineValue),
      active_leads: activeLeads.length,
      commission_pending: round2(commissionPending),
      commission_paid_ytd: round2(commissionPaidYtd),
    };
  }

  // ============================================================
  // Appointments (sales side)
  // ============================================================
  /**
   * Sales appointments only: rows assigned to a vendedor. The trainer listing
   * (`/training/appointments`) returns capacitador rows the same way, so the
   * two profiles never see each other's agenda.
   */
  async listAppointments(actor: RequestUser) {
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      return this.appointments.find({
        where: { assignedRole: 'vendedor' },
        order: { scheduledAt: 'DESC' },
      });
    }
    if (actor.role === Role.VENDEDOR) {
      return this.appointments.find({
        where: { assignedUserId: actor.userId, assignedRole: 'vendedor' },
        order: { scheduledAt: 'DESC' },
      });
    }
    throw new ForbiddenException(NO_SALES_ACCESS);
  }

  async updateAppointment(id: string, dto: UpdateAppointmentDto, actor: RequestUser) {
    this.assertVendedorOrAdmin(actor);
    const appt = await this.appointments.findOne({ where: { id } });
    if (!appt) throw new NotFoundException('No encontramos esta cita. Es posible que haya sido eliminada.');
    if (appt.assignedRole !== 'vendedor') {
      throw new ForbiddenException('Esta cita no pertenece a la agenda de ventas.');
    }
    if (actor.role !== Role.PRINCIPAL_ADMIN && appt.assignedUserId !== actor.userId) {
      throw new ForbiddenException('Solo puedes modificar las citas asignadas a ti.');
    }
    Object.assign(appt, dto);
    return this.appointments.save(appt);
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
