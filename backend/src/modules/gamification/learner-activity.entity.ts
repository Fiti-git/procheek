import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One row per (user, day) the learner did something. Powers the study-streak
 * calendar. Kept separate from learner_stats so history isn't lost.
 */
@Entity({ name: 'learner_activity' })
@Index(['userId', 'day'], { unique: true })
export class LearnerActivity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'date' })
  day!: string;

  // How many XP-earning actions happened that day (for intensity shading).
  @Column({ type: 'int', default: 0 })
  actions!: number;
}
