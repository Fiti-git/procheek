import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * A single application setting (usually an integration secret), keyed by a
 * stable string like 'anthropic_api_key' or 'elevenlabs_api_key'.
 *
 * Secret values are stored ENCRYPTED (AES-256-GCM) in `valueEncrypted`; the
 * plaintext never touches the database. `isSecret` marks values that must be
 * masked when read back through the admin API.
 */
@Entity({ name: 'app_settings' })
export class AppSetting {
  @PrimaryColumn({ type: 'text' })
  key!: string;

  // Encrypted payload (iv:authTag:ciphertext, hex). Null means "not set".
  @Column({ type: 'text', name: 'value_encrypted', nullable: true })
  valueEncrypted!: string | null;

  @Column({ type: 'boolean', name: 'is_secret', default: true })
  isSecret!: boolean;

  // Who last changed it (user id) — light audit trail.
  @Column({ type: 'text', name: 'updated_by', nullable: true })
  updatedBy!: string | null;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
