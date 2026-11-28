import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/**
 * Audit record of every AI action (coach question, lesson generation).
 * Lets the principal admin monitor what the AI is being asked and produces.
 */
@Entity({ name: 'ai_usage_log' })
@Index(['createdAt'])
export class AiUsageLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId!: string | null;

  // 'coach' | 'generator' | 'coach_blocked' | 'generator_blocked'
  @Column({ type: 'text' })
  kind!: string;

  // The user's prompt / source topic (truncated).
  @Column({ type: 'text', nullable: true })
  input!: string | null;

  // Short summary of the result (e.g. "8 blocks" or first chars of reply).
  @Column({ type: 'text', nullable: true })
  summary!: string | null;

  // Course this action related to (for per-course rules + spend breakdown).
  @Column({ type: 'uuid', name: 'course_id', nullable: true })
  courseId!: string | null;

  // Token / character counts for cost estimation.
  @Column({ type: 'int', name: 'input_tokens', default: 0 })
  inputTokens!: number;

  @Column({ type: 'int', name: 'output_tokens', default: 0 })
  outputTokens!: number;

  // Estimated cost of this single action, in USD (micro-dollars avoided;
  // stored as a numeric with 6 decimals for accuracy).
  @Column({
    type: 'numeric',
    name: 'est_cost_usd',
    precision: 12,
    scale: 6,
    default: 0,
  })
  estCostUsd!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
