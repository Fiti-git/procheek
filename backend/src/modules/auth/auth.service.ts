import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { createHash, randomBytes, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Role } from '../../common/roles';
import { UsersService } from '../users/users.service';
import { PasswordReset } from './password-reset.entity';
import { EmailVerification } from './email-verification.entity';
import { RefreshToken } from './refresh-token.entity';
import { TokenBlocklist } from './token-blocklist.entity';
import { MailService } from '../mail/mail.service';
import { User } from '../users/user.entity';
import { Company } from '../companies/company.entity';
import { AuditService } from '../audit/audit.service';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  jti?: string;
}

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * Grace period for a refresh token that was just rotated away.
 *
 * Refresh tokens rotate on every use, which means two browser tabs that renew
 * at the same moment both present the same token: the first rotates it, the
 * second arrives a few hundred milliseconds later holding a token that is now
 * revoked. Rejecting the second would log an active user out — the very bug
 * (BUG-059) that silent renewal exists to prevent.
 *
 * Within this window a rotated token is accepted once more and answered with
 * the replacement that superseded it, so the racing tab converges on the same
 * live session instead of being signed out. Outside the window a revoked token
 * is still refused, which keeps replay of a leaked old token useless.
 */
const REFRESH_REUSE_GRACE_MS = 30 * 1000; // 30 seconds

@Injectable()
export class AuthService {
  constructor(
    private jwt: JwtService,
    private users: UsersService,
    private config: ConfigService,
    private mail: MailService,
    @InjectRepository(PasswordReset) private readonly resets: Repository<PasswordReset>,
    @InjectRepository(EmailVerification) private readonly verifications: Repository<EmailVerification>,
    @InjectRepository(RefreshToken) private readonly refresh: Repository<RefreshToken>,
    @InjectRepository(TokenBlocklist) private readonly blocklist: Repository<TokenBlocklist>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Company) private readonly companyRepo: Repository<Company>,
    private readonly audit: AuditService,
  ) {}

  /**
   * Public self-service signup for individual buyers (e.g. a contractor
   * discovering PROCHECK on the marketing site). Creates a CLIENT user and,
   * when a company name is provided, a one-person CLIENT company so the
   * buyer can later invite teammates. Returns the same { accessToken,
   * refreshToken, user } shape as /auth/login so the caller can transition
   * straight into checkout.
   */
  async registerPublic(dto: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    companyName?: string;
  }, meta: { userAgent?: string; ip?: string } = {}) {
    const email = dto.email.toLowerCase().trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Correo inválido');
    }
    if (!dto.password || dto.password.length < 8) {
      throw new BadRequestException('La contraseña debe tener al menos 8 caracteres');
    }
    if (!dto.firstName?.trim() || !dto.lastName?.trim()) {
      throw new BadRequestException('Nombre y apellido son obligatorios');
    }

    const existing = await this.userRepo.findOne({ where: { email } });
    if (existing) throw new ConflictException('Ese correo ya está registrado');

    let companyId: string | null = null;
    const companyName = dto.companyName?.trim();
    if (companyName) {
      const company = await this.companyRepo.save(
        this.companyRepo.create({
          legalName: companyName,
          type: 'client',
          contactEmail: email,
          status: 'active',
          isActive: true,
        }),
      );
      companyId = company.id;
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.userRepo.save(
      this.userRepo.create({
        email,
        passwordHash,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        // Public self-registration creates a student (employee/alumno) account
        // so the person lands in the learning experience, not the client-admin view.
        role: Role.EMPLOYEE,
        companyId,
        locale: 'es',
        isActive: true,
        mustChangePassword: false,
        isVerified: false,
      }),
    );

    await this.users.touchLastLogin(user.id);

    // Send the account-verification email (non-blocking). Self-signup accounts
    // start unverified; verifying unlocks DC-3 certificate download.
    this.sendVerificationEmail(user.id).catch(() => undefined);

    const { token: accessToken } = this.signAccessToken({ id: user.id, email: user.email, role: user.role });
    const { token: refreshToken } = await this.issueRefreshToken(user.id, meta);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        locale: user.locale,
        mustChangePassword: user.mustChangePassword,
        isVerified: user.isVerified,
      },
    };
  }

  /**
   * Create a student (employee) account for guest checkout. The buyer supplies
   * an email + password while purchasing without logging in first. The account
   * starts UNVERIFIED (certificate download is gated until verification). Returns
   * the created user plus a login session so the caller can log them straight in.
   * Throws ConflictException if the email already belongs to an account — the
   * caller should ask that person to log in instead of silently duplicating.
   */
  async createGuestAccount(
    input: { email: string; password: string; firstName: string; lastName: string },
    meta: { userAgent?: string; ip?: string } = {},
  ) {
    const email = input.email.toLowerCase().trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Correo inválido');
    }
    if (!input.password || input.password.length < 8) {
      throw new BadRequestException('La contraseña debe tener al menos 8 caracteres');
    }
    if (!input.firstName?.trim() || !input.lastName?.trim()) {
      throw new BadRequestException('Nombre y apellido son obligatorios');
    }

    const existing = await this.userRepo.findOne({ where: { email } });
    if (existing) {
      throw new ConflictException('Ese correo ya tiene una cuenta. Inicia sesión para comprar.');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const user = await this.userRepo.save(
      this.userRepo.create({
        email,
        passwordHash,
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        role: Role.EMPLOYEE,
        companyId: null,
        locale: 'es',
        isActive: true,
        mustChangePassword: false,
        isVerified: false,
      }),
    );

    await this.users.touchLastLogin(user.id);

    const { token: accessToken } = this.signAccessToken({ id: user.id, email: user.email, role: user.role });
    const { token: refreshToken } = await this.issueRefreshToken(user.id, meta);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        locale: user.locale,
        mustChangePassword: user.mustChangePassword,
        isVerified: user.isVerified,
      },
    };
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  async requestPasswordReset(email: string): Promise<void> {
    const user = await this.users.findByEmail(email.toLowerCase());
    if (!user || !user.isActive) {
      return;
    }
    const token = randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await this.resets.save(this.resets.create({ userId: user.id, tokenHash, expiresAt }));

    const appUrl = this.config.get<string>('APP_URL', 'http://localhost:3000');
    const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await this.mail.sendPasswordReset(user.email, resetUrl);
  }

  async resetPassword(token: string, newPassword: string) {
    if (newPassword.length < 8) throw new BadRequestException('La nueva contraseña debe tener al menos 8 caracteres.');
    const tokenHash = this.hashToken(token);
    const record = await this.resets.findOne({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('El enlace para restablecer tu contraseña es inválido o ya expiró. Solicita uno nuevo.');
    }
    await this.users.setPassword(record.userId, await bcrypt.hash(newPassword, 10));
    record.usedAt = new Date();
    await this.resets.save(record);

    await this.resets.createQueryBuilder()
      .update()
      .set({ usedAt: new Date() })
      .where('user_id = :uid AND used_at IS NULL', { uid: record.userId })
      .execute();

    // A password change is a security event on a compliance system, so it
    // belongs in the audit trail. Never log the password or the reset token —
    // only that it happened, to whom, and by which route.
    const subject = await this.userRepo.findOne({ where: { id: record.userId } });
    await this.audit.record({
      actorId: record.userId,
      actorEmail: subject?.email ?? undefined,
      actorRole: subject?.role ?? undefined,
      action: 'user.password_reset',
      entityType: 'user',
      entityId: record.userId,
      metadata: { method: 'reset_link' },
    });

    return { ok: true };
  }

  /**
   * Issue a one-time email-verification link and email it to the user. Safe to
   * call repeatedly (a new token supersedes older unused ones at verify time).
   * No-op (silently returns ok) if the account is already verified.
   */
  async sendVerificationEmail(userId: string): Promise<{ ok: boolean; alreadyVerified?: boolean }> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user || !user.isActive) throw new BadRequestException('Cuenta no válida');
    if (user.isVerified) return { ok: true, alreadyVerified: true };

    const token = randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
    await this.verifications.save(this.verifications.create({ userId: user.id, tokenHash, expiresAt }));

    const appUrl = this.config.get<string>('APP_URL', 'http://localhost:3000');
    const verifyUrl = `${appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    const name = user.firstName || user.email;
    await this.mail.sendVerification(user.email, name, verifyUrl);
    return { ok: true };
  }

  /** Consume a verification token and mark the account verified. */
  async verifyEmail(token: string): Promise<{ ok: boolean }> {
    if (!token) throw new BadRequestException('Falta el token de verificación');
    const tokenHash = this.hashToken(token);
    const record = await this.verifications.findOne({ where: { tokenHash } });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('El enlace de verificación es inválido o expiró');
    }
    record.usedAt = new Date();
    await this.verifications.save(record);
    await this.userRepo.update({ id: record.userId }, { isVerified: true });
    // Invalidate any other outstanding tokens for this user.
    await this.verifications.createQueryBuilder()
      .update()
      .set({ usedAt: new Date() })
      .where('user_id = :uid AND used_at IS NULL', { uid: record.userId })
      .execute();
    return { ok: true };
  }

  private signAccessToken(user: { id: string; email: string; role: Role }): { token: string; jti: string } {
    const jti = randomUUID();
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role, jti };
    const token = this.jwt.sign(payload, { expiresIn: ACCESS_TOKEN_TTL_SECONDS });
    return { token, jti };
  }

  private async issueRefreshToken(userId: string, meta: { userAgent?: string; ip?: string }) {
    const token = randomBytes(48).toString('base64url');
    const tokenHash = this.hashToken(token);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    const row = await this.refresh.save(this.refresh.create({
      userId,
      tokenHash,
      expiresAt,
      userAgent: meta.userAgent ?? null,
      ip: meta.ip ?? null,
    }));
    return { token, row };
  }

  async login(email: string, password: string, meta: { userAgent?: string; ip?: string } = {}) {
    const user = await this.users.findByEmail(email);
    if (!user || !user.isActive) throw new UnauthorizedException('Correo o contraseña incorrectos.');

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Correo o contraseña incorrectos.');

    await this.users.touchLastLogin(user.id);

    const { token: accessToken } = this.signAccessToken({ id: user.id, email: user.email, role: user.role });
    const { token: refreshToken } = await this.issueRefreshToken(user.id, meta);

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        locale: user.locale,
        mustChangePassword: user.mustChangePassword,
        isVerified: user.isVerified,
      },
    };
  }

  async refreshTokens(refreshToken: string, meta: { userAgent?: string; ip?: string } = {}) {
    if (!refreshToken) throw new UnauthorizedException('Tu sesión expiró. Vuelve a iniciar sesión.');
    const tokenHash = this.hashToken(refreshToken);
    const record = await this.refresh.findOne({ where: { tokenHash } });
    if (!record || record.expiresAt < new Date()) {
      throw new UnauthorizedException('Tu sesión expiró. Vuelve a iniciar sesión.');
    }
    if (record.revokedAt) {
      // Only a token rotated moments ago by a parallel renewal is tolerated,
      // and only while its replacement is still the live one. A token revoked
      // by logout or a password change has no replacement, so it falls through
      // to the rejection below and the session ends as it should.
      const rotatedRecently =
        !!record.replacedById &&
        Date.now() - record.revokedAt.getTime() <= REFRESH_REUSE_GRACE_MS;
      if (!rotatedRecently) {
        throw new UnauthorizedException('Tu sesión expiró. Vuelve a iniciar sesión.');
      }
    }
    const user = await this.users.findById(record.userId);
    if (!user || !user.isActive) throw new UnauthorizedException('Tu sesión expiró. Vuelve a iniciar sesión.');

    // Rotate. A token already revoked inside the grace window keeps its
    // original revokedAt, so repeated reuse cannot keep sliding the window
    // forward and keep a stale token alive indefinitely.
    const { token: newRefresh, row: newRow } = await this.issueRefreshToken(user.id, meta);
    if (!record.revokedAt) {
      record.revokedAt = new Date();
      record.replacedById = newRow.id;
      await this.refresh.save(record);
    }

    const { token: accessToken } = this.signAccessToken({ id: user.id, email: user.email, role: user.role });

    return {
      accessToken,
      refreshToken: newRefresh,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  async logout(userId: string, jti: string | undefined, tokenExpSeconds: number | undefined, refreshToken?: string) {
    if (jti) {
      const expiresAt = tokenExpSeconds
        ? new Date(tokenExpSeconds * 1000)
        : new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000);
      try {
        await this.blocklist.save(this.blocklist.create({ jti, expiresAt }));
      } catch {
        // Unique conflict is fine.
      }
    }

    if (refreshToken) {
      const tokenHash = this.hashToken(refreshToken);
      const rec = await this.refresh.findOne({ where: { tokenHash } });
      if (rec && rec.userId === userId && !rec.revokedAt) {
        rec.revokedAt = new Date();
        await this.refresh.save(rec);
      }
    } else {
      // Revoke all active refresh tokens for the user.
      await this.refresh.createQueryBuilder()
        .update()
        .set({ revokedAt: new Date() })
        .where('user_id = :uid AND revoked_at IS NULL', { uid: userId })
        .execute();
    }

    return { ok: true };
  }

  async isJtiBlocked(jti: string): Promise<boolean> {
    if (!jti) return false;
    const row = await this.blocklist.findOne({ where: { jti } });
    return !!row;
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    currentJti?: string,
    currentExpSeconds?: number,
  ) {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException('No pudimos verificar tu cuenta. Vuelve a iniciar sesión.');
    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Tu contraseña actual es incorrecta.');
    if (newPassword.length < 8) throw new BadRequestException('La nueva contraseña debe tener al menos 8 caracteres.');
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw new BadRequestException('La nueva contraseña debe ser distinta de la actual.');
    }
    await this.users.setPassword(userId, await bcrypt.hash(newPassword, 10));

    // Revoke every active refresh token for this user (kick other devices).
    await this.refresh.createQueryBuilder()
      .update()
      .set({ revokedAt: new Date() })
      .where('user_id = :uid AND revoked_at IS NULL', { uid: userId })
      .execute();

    // Blocklist the current access-token jti so this session ends everywhere.
    if (currentJti) {
      const expiresAt = currentExpSeconds
        ? new Date(currentExpSeconds * 1000)
        : new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000);
      try {
        await this.blocklist.save(this.blocklist.create({ jti: currentJti, expiresAt }));
      } catch {
        // Unique conflict is fine.
      }
    }

    await this.audit.record({
      actorId: userId,
      actorEmail: user.email,
      actorRole: user.role,
      action: 'user.password_change',
      entityType: 'user',
      entityId: userId,
      metadata: { method: 'self_service', sessionsRevoked: true },
    });

    return {
      ok: true,
      message: 'Contraseña actualizada. Ingresa de nuevo en tus otros dispositivos.',
    };
  }

  sign(payload: JwtPayload): string {
    return this.jwt.sign(payload);
  }
}
