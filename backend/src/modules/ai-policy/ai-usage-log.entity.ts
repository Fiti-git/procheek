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

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
