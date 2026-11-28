import {
  Column,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Per-user learning gamification state: XP, streak, and earned badges.
 * One row per user (userId is the primary key).
 */
@Entity({ name: 'learner_stats' })
export class LearnerStats {
  @PrimaryColumn({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'int', default: 0 })
  xp!: number;

  @Column({ type: 'int', name: 'streak_days', default: 0 })
  streakDays!: number;

  @Column({ type: 'date', name: 'last_active_date', nullable: true })
  lastActiveDate!: string | null;

  @Column({ type: 'int', name: 'lessons_completed', default: 0 })
  lessonsCompleted!: number;

  // Array of earned badge codes, e.g. ['first_lesson','streak_7','nom002_expert'].
  @Column({ type: 'jsonb', default: () => "'[]'" })
  badges!: string[];

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
