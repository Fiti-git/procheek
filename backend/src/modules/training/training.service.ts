import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import { TrainerProfile } from './entities/trainer-profile.entity';
import { Appointment } from './entities/appointment.entity';
import { TrainingSession } from './entities/training-session.entity';
import { VendorProfile } from '../sales/entities/vendor-profile.entity';
import { User } from '../users/user.entity';
import { Role } from '../../common/roles';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';
import { CreateSessionDto } from './dto/create-session.dto';
import { UpdateSessionDto } from './dto/update-session.dto';
import { UpdateTrainerProfileDto } from './dto/update-trainer-profile.dto';

export interface RequestUser {
  userId: string;
  email: string;
  role: Role;
}

@Injectable()
export class TrainingService {
  constructor(
    @InjectRepository(TrainerProfile) private readonly trainers: Repository<TrainerProfile>,
    @InjectRepository(Appointment) private readonly appointments: Repository<Appointment>,
    @InjectRepository(TrainingSession) private readonly sessions: Repository<TrainingSession>,
    @InjectRepository(VendorProfile) private readonly vendors: Repository<VendorProfile>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  // ============================================================
  // Public agenda
  // ============================================================
  async listAvailable(purpose: string) {
    const roles: Role[] =
      purpose === 'demo'
        ? [Role.VENDEDOR]
        : purpose === 'consulting' || purpose === 'training' || purpose === 'follow_up'
        ? [Role.CAPACITADOR, Role.VENDEDOR]
        : [Role.VENDEDOR, Role.CAPACITADOR];

    const users = await this.users.find({
      where: { role: In(roles) as any, isActive: true } as any,
    });

    const results: any[] = [];
    for (const u of users) {
      let specialties: string[] = [];
      let bio: string | null = null;
      let profileActive = true;
      if (u.role === Role.VENDEDOR) {
        const vp = await this.vendors.findOne({ where: { userId: u.id } });
        if (vp) {
          specialties = vp.specialties ?? [];
          bio = vp.bio;
          profileActive = vp.isActive;
        }
      } else if (u.role === Role.CAPACITADOR) {
        const tp = await this.trainers.findOne({ where: { userId: u.id } });
        if (tp) {
          specialties = tp.specialties ?? [];
          bio = tp.bio;
          profileActive = tp.isActive;
        }
      }
      if (!profileActive) continue;
      results.push({
        id: u.id,
        display_name: `${u.firstName} ${u.lastName}`.trim(),
        email: u.email,
        role: u.role,
        specialties,
        bio,
        available_slots: this.nextAvailableSlots(),
      });
    }
    return results;
  }

  private nextAvailableSlots(): string[] {
    const slots: string[] = [];
    const now = new Date();
    let day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const hours = [10, 14, 16];
    let daysFound = 0;
    let i = 1;
    while (daysFound < 3 && i < 14) {
      const candidate = new Date(day);
      candidate.setUTCDate(day.getUTCDate() + i);
      const dow = candidate.getUTCDay();
      if (dow !== 0 && dow !== 6) {
        const h = hours[daysFound];
        candidate.setUTCHours(h, 0, 0, 0);
        slots.push(candidate.toISOString());
        daysFound++;
      }
      i++;
    }
    return slots;
  }

  async createAppointment(dto: CreateAppointmentDto, actor?: RequestUser) {
    if (dto.requester_kind !== 'public' && !actor) {
      throw new ForbiddenException('Authentication required for non-public request');
    }
    const assigned = await this.users.findOne({ where: { id: dto.assigned_user_id } });
    if (!assigned) throw new NotFoundException('Assigned user not found');
    if (assigned.role !== Role.VENDEDOR && assigned.role !== Role.CAPACITADOR) {
      throw new BadRequestException('Assigned user is not a vendedor or capacitador');
    }
    const appt = this.appointments.create({
      requesterKind: dto.requester_kind,
      requesterUserId: actor && dto.requester_kind !== 'public' ? actor.userId : null,
      requesterCompanyName: dto.requester_company_name ?? null,
      requesterContactName: dto.requester_contact_name,
      requesterEmail: dto.requester_email,
      requesterPhone: dto.requester_phone ?? null,
      assignedUserId: dto.assigned_user_id,
      assignedRole: assigned.role === Role.VENDEDOR ? 'vendedor' : 'capacitador',
      purpose: dto.purpose,
      scheduledAt: new Date(dto.scheduled_at),
      durationMin: dto.duration_min ?? 30,
      status: 'requested',
      notes: dto.notes ?? null,
    });
    return this.appointments.save(appt);
  }

  /**
   * Training appointments only: rows assigned to a capacitador. Sales
   * appointments live behind `/sales/appointments`, so the two profiles never
   * see each other's agenda (a vendedor hitting this endpoint gets nothing).
   */
  async listAppointments(actor: RequestUser) {
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      return this.appointments.find({
        where: { assignedRole: 'capacitador' },
        order: { scheduledAt: 'DESC' },
      });
    }
    if (actor.role === Role.CAPACITADOR) {
      return this.appointments.find({
        where: { assignedUserId: actor.userId, assignedRole: 'capacitador' },
        order: { scheduledAt: 'DESC' },
      });
    }
    if (actor.role === Role.VENDEDOR) {
      // Kept allowed for backward compatibility, but a vendedor's agenda is
      // served by /sales/appointments.
      return [];
    }
    throw new ForbiddenException('Insufficient role');
  }

  async updateAppointment(id: string, dto: UpdateAppointmentDto, actor: RequestUser) {
    const a = await this.appointments.findOne({ where: { id } });
    if (!a) throw new NotFoundException('Appointment not found');
    if (
      actor.role !== Role.PRINCIPAL_ADMIN &&
      a.assignedUserId !== actor.userId
    ) {
      throw new ForbiddenException('Cannot update this appointment');
    }
    Object.assign(a, dto);
    return this.appointments.save(a);
  }

  // ============================================================
  // Training sessions
  // ============================================================
  async listSessions(actor: RequestUser) {
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      return this.sessions.find({ order: { scheduledAt: 'DESC' } });
    }
    if (actor.role === Role.CAPACITADOR) {
      return this.sessions.find({
        where: { capacitadorId: actor.userId },
        order: { scheduledAt: 'DESC' },
      });
    }
    throw new ForbiddenException('Insufficient role');
  }

  async createSession(dto: CreateSessionDto, actor: RequestUser) {
    if (actor.role !== Role.PRINCIPAL_ADMIN && actor.role !== Role.CAPACITADOR) {
      throw new ForbiddenException('Capacitador or admin only');
    }
    // Only the principal admin needs to specify which capacitador owns the
    // session. A capacitador is always the owner of the sessions they create,
    // so we auto-fill from the actor and ignore any capacitadorId in the body.
    let capacitadorId: string;
    if (actor.role === Role.PRINCIPAL_ADMIN) {
      if (!dto.capacitadorId) throw new BadRequestException('capacitadorId required for admin');
      capacitadorId = dto.capacitadorId;
    } else {
      capacitadorId = actor.userId;
    }
    const s = this.sessions.create({
      capacitadorId,
      clientCompanyId: dto.clientCompanyId ?? null,
      courseId: dto.courseId ?? null,
      title: dto.title,
      scheduledAt: new Date(dto.scheduledAt),
      durationHours: dto.durationHours ?? null,
      attendeeCount: dto.attendeeCount ?? 0,
      location: dto.location ?? null,
      notes: dto.notes ?? null,
      status: 'scheduled',
    });
    return this.sessions.save(s);
  }

  async updateSession(id: string, dto: UpdateSessionDto, actor: RequestUser) {
    const s = await this.sessions.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Session not found');
    if (actor.role !== Role.PRINCIPAL_ADMIN && s.capacitadorId !== actor.userId) {
      throw new ForbiddenException('Cannot update this session');
    }
    // A delivered session is a compliance record (it backs the DC-3), so it
    // cannot be walked back to scheduled or cancelled. Its details may still be
    // corrected.
    if (
      s.status === 'delivered' &&
      dto.status !== undefined &&
      dto.status !== 'delivered'
    ) {
      throw new BadRequestException(
        'Una sesión ya impartida no se puede cancelar ni reagendar',
      );
    }
    Object.assign(s, {
      ...dto,
      scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : s.scheduledAt,
      deliveredAt: dto.deliveredAt ? new Date(dto.deliveredAt) : s.deliveredAt,
    });
    if (dto.status === 'delivered' && !s.deliveredAt) {
      s.deliveredAt = new Date();
    }
    return this.sessions.save(s);
  }

  async deleteSession(id: string, actor: RequestUser) {
    const s = await this.sessions.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Session not found');
    if (actor.role !== Role.PRINCIPAL_ADMIN && s.capacitadorId !== actor.userId) {
      throw new ForbiddenException('Cannot delete this session');
    }
    // Delivered sessions back the DC-3 record; only the principal admin may
    // remove one.
    if (s.status === 'delivered' && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new BadRequestException(
        'Una sesión ya impartida no se puede eliminar; contacta al administrador',
      );
    }
    await this.sessions.delete(id);
    return { id, deleted: true };
  }

  // ============================================================
  // Trainer profile
  // ============================================================
  async getMyTrainerProfile(actor: RequestUser) {
    const p = await this.trainers.findOne({ where: { userId: actor.userId } });
    if (!p) {
      return {
        userId: actor.userId,
        aceRegistration: '',
        stpsRegistration: '',
        rfc: '',
        hourlyRate: 0,
        specialties: [] as string[],
        bio: '',
        availability: {} as Record<string, unknown>,
      };
    }
    return p;
  }

  async getTrainerProfile(userId: string, actor: RequestUser) {
    if (actor.role !== Role.PRINCIPAL_ADMIN && actor.userId !== userId) {
      throw new ForbiddenException('Cannot access this profile');
    }
    const p = await this.trainers.findOne({ where: { userId } });
    if (!p) throw new NotFoundException('Trainer profile not found');
    return p;
  }

  async updateTrainerProfile(userId: string, dto: UpdateTrainerProfileDto, actor: RequestUser) {
    if (actor.role !== Role.PRINCIPAL_ADMIN && actor.userId !== userId) {
      throw new ForbiddenException('Cannot update this profile');
    }
    let p = await this.trainers.findOne({ where: { userId } });
    if (!p) {
      // First-save upsert: a user with the capacitador role may call this
      // before an entity row exists (getMyTrainerProfile returns a stub for
      // the UI). Create the row with their input so the save succeeds.
      p = this.trainers.create({ userId });
    }
    Object.assign(p, dto);
    return this.trainers.save(p);
  }

  // ============================================================
  // Dashboard
  // ============================================================

  /**
   * First and last instant (as UTC Date objects) of the calendar month that
   * `ref` falls in, measured in the business timezone. Using plain
   * `Date.UTC(...)` month boundaries mis-bucketed sessions delivered in the
   * evening of the last local day of a month, which read as the 1st in UTC.
   */
  private localMonthRangeUtc(ref: Date, timeZone = TrainingService.BUSINESS_TZ) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(ref);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    const year = get('year');
    const month = get('month'); // 1-12

    // Offset of the zone at `ref`, derived from the difference between the
    // local wall clock and the UTC instant.
    const asUtc = Date.UTC(
      year,
      month - 1,
      get('day'),
      get('hour') % 24,
      get('minute'),
      get('second'),
    );
    const offsetMs = asUtc - Math.floor(ref.getTime() / 1000) * 1000;

    const start = new Date(Date.UTC(year, month - 1, 1) - offsetMs);
    const end = new Date(Date.UTC(year, month, 1) - offsetMs - 1);
    return { start, end };
  }

  private static readonly BUSINESS_TZ = 'America/Mexico_City';

  async dashboardSummary(actor: RequestUser) {
    if (actor.role !== Role.CAPACITADOR && actor.role !== Role.PRINCIPAL_ADMIN) {
      throw new ForbiddenException('Insufficient role');
    }
    // The principal admin does not own sessions, so scoping the KPIs to their
    // own user id always returned zeros. Admin sees the whole operation; a
    // capacitador only their own sessions.
    const isAdmin = actor.role === Role.PRINCIPAL_ADMIN;
    const ownerScope = isAdmin ? {} : { capacitadorId: actor.userId };

    // The month window is computed in the business timezone (America/Mexico_City,
    // UTC-6) and then expressed as UTC instants, so a session delivered late on
    // the last local day of the month is not pushed into the next month (and a
    // session delivered in the first local hours of a month is not pulled back).
    const { start: monthStart, end: monthEnd } = this.localMonthRangeUtc(new Date());

    // A session counts for the month it was DELIVERED in; one still scheduled
    // counts for the month it is scheduled in. Filtering everything by
    // scheduledAt hid sessions scheduled months ago but delivered this month.
    const candidates = await this.sessions.find({
      where: [
        { ...ownerScope, scheduledAt: Between(monthStart, monthEnd) },
        { ...ownerScope, deliveredAt: Between(monthStart, monthEnd) },
      ] as any,
    });
    const inMonth = (d: Date | null | undefined) =>
      !!d && d.getTime() >= monthStart.getTime() && d.getTime() <= monthEnd.getTime();
    const mtdSessions = candidates.filter((s) =>
      s.status === 'delivered' ? inMonth(s.deliveredAt) : inMonth(s.scheduledAt),
    );
    const hoursDelivered = mtdSessions
      .filter((s) => s.status === 'delivered')
      .reduce((sum, s) => sum + Number(s.durationHours ?? 0), 0);
    const totalAttendees = mtdSessions.reduce((sum, s) => sum + (s.attendeeCount ?? 0), 0);
    const avgAttendees = mtdSessions.length > 0 ? totalAttendees / mtdSessions.length : 0;

    const apptScope = isAdmin ? {} : { assignedUserId: actor.userId };
    const upcoming = await this.appointments.count({
      where: [
        { ...apptScope, status: 'requested' },
        { ...apptScope, status: 'confirmed' },
      ] as any,
    });

    return {
      sessions_this_month: mtdSessions.length,
      hours_delivered: Math.round(hoursDelivered * 100) / 100,
      upcoming_appointments: upcoming,
      avg_attendees: Math.round(avgAttendees * 10) / 10,
    };
  }
}
