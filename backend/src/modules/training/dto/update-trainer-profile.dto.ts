import {
  IsArray,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';

// Blank input clears the field rather than failing the format check — the UI
// sends "" for an untouched optional field. Because class-validator's
// @IsOptional() skips null as well as undefined, a cleared field also skips the
// format check, so a legacy or blank value never blocks edits to other fields.
const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? (value.trim() === '' ? null : value.trim()) : value;

// Same, but also upper-cases: the SAT issues the RFC in upper case.
const emptyToNullUpper = ({ value }: { value: unknown }) => {
  const v = emptyToNull({ value });
  return typeof v === 'string' ? v.toUpperCase() : v;
};

// RFC (Registro Federal de Contribuyentes). Persona física: 4 letters + 6 date
// digits (YYMMDD) + 3 homoclave characters = 13. Persona moral: 3 letters + the
// same 6 digits + 3 homoclave = 12. The homoclave is two alphanumerics plus a
// check character (0-9 or A, so [0-9A-Z] covers it).
export const RFC_REGEX =
  /^([A-ZÑ&]{3,4})\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z\d]{2}[A-Z\d]$/;

export class UpdateTrainerProfileDto {
  // STPS Agente Capacitador Externo registration. Deliberately permissive: we
  // do not have the authoritative STPS format, so we only trim and require a
  // non-empty string rather than reject plausible values (e.g. "AC-0001") on a
  // guess. Tighten this once the client supplies the real format.
  @Transform(emptyToNull)
  @IsOptional()
  @IsString()
  @MaxLength(64, { message: 'El registro STPS es demasiado largo' })
  stpsRegistration?: string;

  @Transform(emptyToNullUpper)
  @IsOptional()
  @IsString()
  @Matches(RFC_REGEX, {
    message:
      'RFC inválido. Debe tener 12 caracteres (persona moral) o 13 (persona física), p. ej. XAXX010101000',
  })
  rfc?: string;

  @IsOptional() @IsNumber() @Min(0)
  hourlyRate?: number;

  @IsOptional() @IsString()
  bio?: string;

  @IsOptional() @IsArray()
  specialties?: string[];

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}
