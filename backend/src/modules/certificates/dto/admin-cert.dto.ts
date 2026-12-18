import { IsDateString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Transform } from 'class-transformer';

export class AdminIssueCertDto {
  @Transform(({ value, obj }) => value ?? obj?.enrollment_id)
  @IsOptional() @IsUUID()
  enrollmentId?: string;

  // Accept snake_case aliases so admin issue for another user cannot silently
  // fall through and mis-assign the certificate.
  @Transform(({ value, obj }) => value ?? obj?.user_id)
  @IsOptional() @IsUUID()
  userId?: string;

  @Transform(({ value, obj }) => value ?? obj?.course_id)
  @IsOptional() @IsUUID()
  courseId?: string;

  @Transform(({ value, obj }) => value ?? obj?.dc3_folio)
  @IsOptional() @IsString() @Length(1, 100)
  dc3Folio?: string;

  @Transform(({ value, obj }) => value ?? obj?.expires_at)
  @IsOptional() @IsDateString()
  expiresAt?: string;
}

/**
 * Revoking voids a legally meaningful DC-3 and is irreversible, so the reason
 * is REQUIRED (BUG-046): it is written to the audit trail and sent to the
 * holder, and "Revoked by administrator" told nobody anything. Whitespace is
 * trimmed first so a space bar can't stand in for a reason.
 */
export class RevokeCertDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Indica el motivo de la revocación.' })
  @Length(5, 500, {
    message:
      'El motivo de la revocación debe tener entre 5 y 500 caracteres.',
  })
  reason!: string;
}
