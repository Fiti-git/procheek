import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { AiUsageLog } from './ai-usage-log.entity';

// Approximate published list prices (USD), kept here so the estimate is
// transparent and easy to update. These are estimates for budgeting, not
// exact billing.
const CLAUDE_INPUT_PER_MTOK = 1.0; // Haiku-class input, $ per 1M tokens
const CLAUDE_OUTPUT_PER_MTOK = 5.0; // Haiku-class output, $ per 1M tokens
const ELEVENLABS_PER_1K_CHARS = 0.3; // $ per 1,000 characters (plan-dependent)

export interface RecordInput {
  kind: string;
  userId?: string | null;
  input?: string | null;
  summary?: string | null;
  courseId?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  chars?: number; // for ElevenLabs character-based cost
}

@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  constructor(
    @InjectRepository(AiUsageLog)
    private readonly repo: Repository<AiUsageLog>,
  ) {}

  private estimateCost(opts: RecordInput): number {
    const inTok = opts.inputTokens ?? 0;
    const outTok = opts.outputTokens ?? 0;
    const chars = opts.chars ?? 0;
    const claude =
      (inTok / 1_000_000) * CLAUDE_INPUT_PER_MTOK +
      (outTok / 1_000_000) * CLAUDE_OUTPUT_PER_MTOK;
    const eleven = (chars / 1000) * ELEVENLABS_PER_1K_CHARS;
    return claude + eleven;
  }

  async record(
    kindOrOpts: string | RecordInput,
    userId?: string | null,
    input?: string | null,
    summary?: string | null,
  ) {
    // Back-compat: record('coach', userId, input, summary) OR record({...}).
    const opts: RecordInput =
      typeof kindOrOpts === 'string'
        ? { kind: kindOrOpts, userId, input, summary }
        : kindOrOpts;
    try {
      const cost = this.estimateCost(opts);
      const row = this.repo.create({
        kind: opts.kind,
        userId: opts.userId ?? null,
        input: opts.input ? opts.input.slice(0, 500) : null,
        summary: opts.summary ? opts.summary.slice(0, 300) : null,
        courseId: opts.courseId ?? null,
        inputTokens: opts.inputTokens ?? 0,
        outputTokens: opts.outputTokens ?? 0,
        estCostUsd: cost.toFixed(6),
      });
      await this.repo.save(row);
    } catch (e) {
      // Logging must never break the AI call itself.
      this.logger.warn(`Failed to record AI usage: ${(e as Error).message}`);
    }
  }

  /** Count a user's coach messages in the last 24h (for rate limiting). */
  async coachCountToday(userId: string): Promise<number> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return this.repo.count({
      where: { userId, kind: 'coach', createdAt: Between(since, new Date()) },
    });
  }

  /** Recent usage for the admin audit view. */
  async recent(limit = 100) {
    const rows = await this.repo.find({
      order: { createdAt: 'DESC' },
      take: Math.min(limit, 500),
    });
    return rows;
  }

  /**
   * Month-to-date spend estimate + a simple projection for the full month.
   * USD and an approximate MXN conversion for the admin dashboard.
   */
  async monthlySpend(usdToMxn = 18) {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const rows = await this.repo.find({
      where: { createdAt: Between(monthStart, now) },
    });
    const sum = (filter: (r: AiUsageLog) => boolean) =>
      rows
        .filter(filter)
        .reduce((acc, r) => acc + Number(r.estCostUsd || 0), 0);

    // Every logged `kind` must land in exactly one bucket, otherwise the
    // breakdown silently under-reports the total (BUG-025). `other` is the
    // catch-all for any kind added later, so the buckets partition every row
    // and always sum to the true total even before this map is updated —
    // which is why the total below is derived from them rather than computed
    // separately over all rows.
    const bucketed = new Set<string>();
    const sumKinds = (kinds: string[]) => {
      kinds.forEach((k) => bucketed.add(k));
      return sum((r) => kinds.includes(r.kind));
    };
    const coach = sumKinds(['coach', 'coach_blocked']);
    const generator = sumKinds(['generator', 'generator_blocked']);
    const voice = sumKinds(['tts']);
    const studyPlan = sumKinds(['study_plan']);
    const nudge = sumKinds(['nudge']);
    const practice = sumKinds(['practice', 'practice_review']);
    const other = sum((r) => !bucketed.has(r.kind));

    const round = (n: number) => Math.round(n * 100) / 100;
    // USD amounts here are typically fractions of a dollar; rounding them to
    // cents made the breakdown look like it didn't reconcile with the total.
    // Keep 4 decimals for USD, and derive the total from the buckets so the
    // two always agree exactly (BUG-025).
    const usd = (n: number) => Math.round(n * 10000) / 10000;
    const breakdownUsd = {
      coach: usd(coach),
      generator: usd(generator),
      voice: usd(voice),
      studyPlan: usd(studyPlan),
      nudge: usd(nudge),
      practice: usd(practice),
      other: usd(other),
    };
    // The sum of the displayed buckets is the ONE source every other figure is
    // derived from — USD, MXN and the projection alike. Deriving MXN from the
    // raw total instead would leave the converted figure a sub-cent off the
    // USD it is supposed to convert, which defeats the point of this fix.
    const spentUsd = usd(
      Object.values(breakdownUsd).reduce((a, b) => a + b, 0),
    );

    // Linear projection: spend so far / days elapsed * days in month.
    const dayOfMonth = now.getDate();
    const daysInMonth = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      0,
    ).getDate();
    const projectedUsd = usd(
      dayOfMonth > 0 ? (spentUsd / dayOfMonth) * daysInMonth : spentUsd,
    );

    return {
      monthLabel: monthStart.toLocaleDateString('es-MX', {
        month: 'long',
        year: 'numeric',
      }),
      usdToMxn,
      actions: rows.length,
      spentUsd,
      spentMxn: round(spentUsd * usdToMxn),
      projectedUsd,
      projectedMxn: round(projectedUsd * usdToMxn),
      breakdownUsd,
    };
  }

  /** Aggregate counts for the admin dashboard (last 24h). */
  async stats() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await this.repo.find({
      where: { createdAt: Between(since, new Date()) },
    });
    const by = (k: string) => rows.filter((r) => r.kind === k).length;
    return {
      windowHours: 24,
      coach: by('coach'),
      generator: by('generator'),
      coachBlocked: by('coach_blocked'),
      generatorBlocked: by('generator_blocked'),
      total: rows.length,
    };
  }
}
