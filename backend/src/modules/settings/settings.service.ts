import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { AppSetting } from './app-setting.entity';
import {
  decryptSecret,
  encryptSecret,
  hasEncryptionKey,
  maskSecret,
} from './crypto.util';

/**
 * Catalog of managed integration keys. `key` is the DB key; `envVar` is the
 * .env fallback. Adding a provider here surfaces it in the admin UI.
 */
export interface ProviderSpec {
  key: string;
  label: string;
  envVar: string;
  docsHint: string;
}

export const PROVIDERS: ProviderSpec[] = [
  {
    key: 'anthropic_api_key',
    label: 'Anthropic (Claude) — Coach IA',
    envVar: 'ANTHROPIC_API_KEY',
    docsHint: 'Potencia el Coach IA dentro de las lecciones.',
  },
  {
    key: 'elevenlabs_api_key',
    label: 'ElevenLabs — Voz natural',
    envVar: 'ELEVENLABS_API_KEY',
    docsHint: 'Narración con voz natural en español (MP3).',
  },
  {
    key: 'elevenlabs_voice_id',
    label: 'ElevenLabs — Voice ID',
    envVar: 'ELEVENLABS_VOICE_ID',
    docsHint: 'ID de la voz a usar (opcional; usa una voz por defecto).',
  },
];

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    @InjectRepository(AppSetting)
    private readonly repo: Repository<AppSetting>,
    private readonly config: ConfigService,
  ) {}

  private encKey(): string | undefined {
    return this.config.get<string>('APP_ENCRYPTION_KEY');
  }

  /**
   * Resolves the effective value for a provider key.
   * Precedence: DB (decrypted) → .env fallback → null.
   */
  async resolve(key: string): Promise<string | null> {
    const spec = PROVIDERS.find((p) => p.key === key);
    const encKey = this.encKey();

    if (hasEncryptionKey(encKey)) {
      const row = await this.repo.findOne({ where: { key } });
      if (row?.valueEncrypted) {
        try {
          const val = decryptSecret(row.valueEncrypted, encKey);
          if (val) return val;
        } catch (e) {
          this.logger.error(
            `Failed to decrypt setting "${key}" — check APP_ENCRYPTION_KEY`,
          );
        }
      }
    }

    // Fallback to environment.
    if (spec) {
      const envVal = this.config.get<string>(spec.envVar);
      if (envVal) return envVal;
    }
    return null;
  }

  /** Saves (encrypts) a secret. Empty value clears the stored key. */
  async set(key: string, rawValue: string, updatedBy: string | null) {
    const encKey = this.encKey();
    if (!hasEncryptionKey(encKey)) {
      throw new Error(
        'APP_ENCRYPTION_KEY no está configurada en el servidor; no se puede guardar el secreto de forma segura.',
      );
    }
    const value = rawValue.trim();
    let row = await this.repo.findOne({ where: { key } });
    if (!row) {
      row = this.repo.create({ key, isSecret: true });
    }
    row.valueEncrypted = value ? encryptSecret(value, encKey) : null;
    row.updatedBy = updatedBy;
    await this.repo.save(row);
    return { key, configured: !!value };
  }

  /**
   * Admin view: every provider with whether it's configured and a masked
   * preview. Never returns plaintext secrets.
   */
  async adminList() {
    const encKey = this.encKey();
    const encryptionAvailable = hasEncryptionKey(encKey);
    const rows = encryptionAvailable
      ? await this.repo.find()
      : ([] as AppSetting[]);
    const byKey = new Map(rows.map((r) => [r.key, r]));

    return {
      encryptionAvailable,
      providers: PROVIDERS.map((p) => {
        const row = byKey.get(p.key);
        let masked = '';
        let source: 'db' | 'env' | 'none' = 'none';

        if (encryptionAvailable && row?.valueEncrypted) {
          source = 'db';
          try {
            masked = maskSecret(decryptSecret(row.valueEncrypted, encKey!));
          } catch {
            masked = '(error al descifrar)';
          }
        } else if (this.config.get<string>(p.envVar)) {
          source = 'env';
          masked = maskSecret(this.config.get<string>(p.envVar) || '');
        }

        return {
          key: p.key,
          label: p.label,
          docsHint: p.docsHint,
          configured: source !== 'none',
          source,
          masked,
          updatedAt: row?.updatedAt ?? null,
        };
      }),
    };
  }
}
