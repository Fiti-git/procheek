import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { AiUsageLog } from './ai-usage-log.entity';

@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  constructor(
    @InjectRepository(AiUsageLog)
    private readonly repo: Repository<AiUsageLog>,
  ) {}

  async record(
    kind: string,
    userId: string | null,
    input: string | null,
    summary: string | null,
  ) {
    try {
      const row = this.repo.create({
        kind,
        userId,
        input: input ? input.slice(0, 500) : null,
        summary: summary ? summary.slice(0, 300) : null,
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
