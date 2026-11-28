import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type CoachRole = 'user' | 'assistant' | 'system';

@Entity({ name: 'ai_coach_messages' })
@Index(['userId', 'moduleId', 'createdAt'])
export class AiCoachMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'uuid', name: 'module_id' })
  moduleId!: string;

  @Column({ type: 'uuid', name: 'course_id' })
  courseId!: string;

  @Column({ type: 'text' })
  role!: CoachRole;

  @Column({ type: 'text' })
  content!: string;

  // Token usage reported by the model, for billing/limits.
  @Column({ type: 'jsonb', nullable: true })
  usage!: any;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
