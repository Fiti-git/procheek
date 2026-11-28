import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppSetting } from '../settings/app-setting.entity';

const POLICY_KEY = 'ai_policy';

/**
 * Admin-controlled governance for the AI features (Coach + lesson Generator).
 * Stored as a single JSON row in app_settings (non-secret). Safe defaults are
 * applied so the system is governed even before an admin touches it.
 */
export interface AiPolicy {
  coachEnabled: boolean;
  generatorEnabled: boolean;
  strictMode: boolean; // Coach refuses off-topic (non-safety) questions
  coachDailyLimit: number; // max coach messages per user / 24h
  generatorMaxBlocks: number; // cap blocks a generated lesson may contain
  requireApproval: boolean; // generated lessons must be approved before students see them
  customRules: string; // free-text rules injected into every AI call
}

export const DEFAULT_POLICY: AiPolicy = {
  coachEnabled: true,
  generatorEnabled: true,
  strictMode: true,
  coachDailyLimit: 50,
  generatorMaxBlocks: 12,
  requireApproval: true,
  customRules: '',
};

@Injectable()
export class AiPolicyService {
  constructor(
    @InjectRepository(AppSetting)
    private readonly repo: Repository<AppSetting>,
  ) {}

  async get(): Promise<AiPolicy> {
    const row = await this.repo.findOne({ where: { key: POLICY_KEY } });
    if (!row?.valueEncrypted) return { ...DEFAULT_POLICY };
    try {
      const parsed = JSON.parse(row.valueEncrypted) as Partial<AiPolicy>;
      return this.normalize(parsed);
    } catch {
      return { ...DEFAULT_POLICY };
    }
  }

  async set(patch: Partial<AiPolicy>, updatedBy: string | null) {
    const current = await this.get();
    const next = this.normalize({ ...current, ...patch });
    let row = await this.repo.findOne({ where: { key: POLICY_KEY } });
    if (!row) {
      row = this.repo.create({ key: POLICY_KEY, isSecret: false });
    }
    // Policy is non-secret config; stored as plain JSON in the same column.
    row.valueEncrypted = JSON.stringify(next);
    row.isSecret = false;
    row.updatedBy = updatedBy;
    await this.repo.save(row);
    return next;
  }

  /**
   * Builds the guardrail text injected into every AI system prompt. Combines
   * strict-mode rails with the admin's custom rules.
   */
  buildGuardrails(policy: AiPolicy): string {
    const parts: string[] = [];
    if (policy.strictMode) {
      parts.push(
        'REGLAS OBLIGATORIAS:',
        '- Responde ÚNICAMENTE sobre seguridad y salud en el trabajo, normas STPS/NOM, y el contenido de la lección actual.',
        '- Si te preguntan algo fuera de ese tema (tareas escolares, temas médicos personales, asuntos legales, política, o cualquier cosa ajena a la seguridad laboral), responde amablemente que solo puedes ayudar con el contenido de capacitación en seguridad.',
        '- No inventes datos, cifras ni requisitos normativos que no estén en el material.',
        '- Responde siempre en español claro y profesional.',
      );
    }
    if (policy.customRules.trim()) {
      parts.push('REGLAS ADICIONALES DEL ADMINISTRADOR:', policy.customRules.trim());
    }
    return parts.join('\n');
  }

  private normalize(p: Partial<AiPolicy>): AiPolicy {
    const clampInt = (v: unknown, min: number, max: number, dflt: number) => {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n)) return dflt;
      return Math.max(min, Math.min(max, n));
    };
    return {
      coachEnabled: p.coachEnabled !== false,
      generatorEnabled: p.generatorEnabled !== false,
      strictMode: p.strictMode !== false,
      coachDailyLimit: clampInt(p.coachDailyLimit, 1, 1000, 50),
      generatorMaxBlocks: clampInt(p.generatorMaxBlocks, 3, 30, 12),
      requireApproval: p.requireApproval !== false,
      customRules:
        typeof p.customRules === 'string'
          ? p.customRules.slice(0, 4000)
          : '',
    };
  }
}
