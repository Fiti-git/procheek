import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'block_completions' })
@Index(['enrollmentId', 'blockId'], { unique: true })
export class BlockCompletion {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'enrollment_id' })
  enrollmentId!: string;

  @Column({ type: 'uuid', name: 'block_id' })
  blockId!: string;

  @Column({ type: 'uuid', name: 'module_id' })
  moduleId!: string;

  // For question blocks: which option id the user picked and if it was correct.
  @Column({ type: 'jsonb', name: 'result', nullable: true })
  result!: any;

  @CreateDateColumn({ name: 'completed_at', type: 'timestamptz' })
  completedAt!: Date;
}
