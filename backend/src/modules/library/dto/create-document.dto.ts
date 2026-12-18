import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

const CATEGORIES = [
  'general',
  'nom_009',
  'nom_017',
  'nom_002',
  'nom_019',
  'nom_036',
  'other',
] as const;

export class CreateDocumentDto {
  @ApiProperty()
  @IsString()
  @Length(2, 300)
  title!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(0, 4000)
  description?: string;

  @ApiPropertyOptional({ enum: CATEGORIES })
  @IsOptional()
  @IsEnum(CATEGORIES)
  category?: (typeof CATEGORIES)[number];

  @ApiProperty()
  @IsString()
  fileType!: string;

  @ApiProperty()
  @IsString()
  fileUrl!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  fileSizeBytes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  thumbnailUrl?: string;

  /**
   * Official NOM reference, e.g. NOM-030-STPS-2009. Validated so a mistyped
   * year ("NOM-030-STPS-20090") cannot be saved from the admin form (BUG-028).
   */
  @ApiPropertyOptional({ example: 'NOM-030-STPS-2009' })
  @IsOptional()
  @IsString()
  @Matches(/^NOM-\d{3}(-[A-Z]{2,6})?(-\d{4})?$/i, {
    message:
      'nomReference debe tener el formato NOM-030-STPS-2009 (3 dígitos y año de 4 dígitos)',
  })
  nomReference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  industry?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFree?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}
