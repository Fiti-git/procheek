import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Role } from '../../common/roles';

@Entity({ name: 'users' })
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index({ unique: true })
  @Column({ type: 'text' })
  email!: string;

  @Column({ type: 'text', name: 'password_hash' })
  passwordHash!: string;

  @Column({ type: 'text', name: 'first_name' })
  firstName!: string;

  @Column({ type: 'text', name: 'last_name' })
  lastName!: string;

  @Column({ type: 'text', name: 'role_code' })
  role!: Role;

  @Column({ type: 'uuid', name: 'company_id', nullable: true })
  companyId!: string | null;

  @Column({ type: 'text', nullable: true })
  curp!: string | null;

  @Column({ type: 'text', default: 'es' })
  locale!: string;

  @Column({ type: 'text', nullable: true, unique: true })
  username!: string | null;

  @Column({ type: 'text', nullable: true })
  phone!: string | null;

  @Column({ type: 'text', nullable: true })
  address!: string | null;

  @Column({ type: 'text', nullable: true })
  city!: string | null;

  @Column({ type: 'text', nullable: true })
  state!: string | null;

  @Column({ type: 'text', nullable: true })
  zip!: string | null;

  @Column({ type: 'text', nullable: true, default: 'America/Mexico_City' })
  timezone!: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive!: boolean;

  @Column({ type: 'boolean', name: 'must_change_password', default: false })
  mustChangePassword!: boolean;

  // Account verification. Guest-checkout and public self-signup accounts start
  // unverified; verification (email confirmation) is required before the DC-3
  // certificate can be downloaded from the learner's own dashboard.
  @Column({ type: 'boolean', name: 'is_verified', default: false })
  isVerified!: boolean;

  @Column({ type: 'timestamptz', name: 'last_login_at', nullable: true })
  lastLoginAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  rfc!: string | null;

  @Column({ type: 'text', name: 'razon_social', nullable: true })
  razonSocial!: string | null;

  @Column({ type: 'text', name: 'codigo_postal', nullable: true })
  codigoPostal!: string | null;

  @Column({ type: 'text', name: 'regimen_fiscal', nullable: true })
  regimenFiscal!: string | null;

  @Column({ type: 'text', name: 'uso_cfdi', nullable: true })
  usoCfdi!: string | null;

  @Column({ type: 'boolean', name: 'siempre_facturar', default: false })
  siempreFacturar!: boolean;

  @Column({ type: 'boolean', name: 'contribuyente_ieps', default: false })
  contribuyenteIeps!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
