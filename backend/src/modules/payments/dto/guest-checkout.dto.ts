import { ArrayMinSize, IsArray, IsEmail, IsString, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CheckoutItemDto } from './checkout.dto';

/**
 * Guest checkout: buy courses without logging in first. The backend creates
 * (or rejects, if the email already exists) a student account at purchase time,
 * runs the same payment + invoice + enrollment flow, and returns a session so
 * the buyer is logged straight in. The account starts unverified.
 */
export class GuestCheckoutDto {
  @IsEmail()
  email!: string;

  @IsString() @MinLength(1)
  firstName!: string;

  @IsString() @MinLength(1)
  lastName!: string;

  @IsString() @MinLength(8)
  password!: string;

  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => CheckoutItemDto)
  items!: CheckoutItemDto[];
}
