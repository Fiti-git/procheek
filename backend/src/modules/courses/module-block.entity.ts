import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type BlockType =
  | 'text'
  | 'reveal_card'
  | 'hotspot'
  | 'question'
  | 'ordering'
  | 'flashcard_deck'
  | 'matching'
  | 'scenario'
  | 'find_hazards'
  | 'sorting'
  | 'fill_blank'
  | 'label_diagram'
  | 'slider'
  | 'interactive_video'
  | 'image'
  | 'video'
  | 'callout';

@Entity({ name: 'module_blocks' })
@Index(['moduleId', 'position'])
export class ModuleBlock {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'module_id' })
  moduleId!: string;

  @Column({ type: 'int' })
  position!: number;

  @Column({ type: 'text', name: 'block_type' })
  blockType!: BlockType;

  // Per-block narration text (what the voice reads). For 'text' blocks this is
  // usually the same as body; for interactive blocks it describes the activity.
  @Column({ type: 'text', name: 'narration_es', nullable: true })
  narrationEs!: string | null;

  // Freeform JSON payload — shape depends on blockType.
  // text:           { body: string }
  // reveal_card:     { front: string, back: string }
  // hotspot:         { imageUrl: string, regions: Array<{ x, y, w, h, label, info }> }
  // question:        { prompt: string, options: Array<{ id, text, correct, explanation }>, multi?: boolean }
  // ordering:        { prompt: string, items: Array<{ id, text }> }  // stored in CORRECT order
  // flashcard_deck:  { title?: string, cards: Array<{ id, front, back }> }  // review, non-graded
  // matching:        { prompt: string, pairs: Array<{ id, left, right }> }  // match left->right
  // scenario:        { prompt: string, steps: Array<{ id, text, options: Array<{ id, text, feedback, next?: stepId|null, outcome?: 'good'|'bad' }> }>, startStepId: string }
  // find_hazards:    { prompt: string, imageUrl: string, hazards: Array<{ id, x, y, w, h, label }> }  // tap every hazard
  // sorting:         { prompt: string, buckets: Array<{ id, label }>, items: Array<{ id, text, bucketId }> }  // drag items to correct bucket
  // fill_blank:      { prompt: string, segments: Array<{ text?: string, blankId?: string }>, blanks: Array<{ id, answer, options?: string[] }> }
  // label_diagram:   { prompt: string, imageUrl: string, targets: Array<{ id, x, y, label }>, labels: Array<{ id, text }> }  // drag label->target (target.id === label.id is correct)
  // slider:          { prompt: string, min: number, max: number, step?: number, unit?: string, answer: number, tolerance?: number }
  // interactive_video: { videoUrl: string, checkpoints: Array<{ id, atSeconds, prompt, options: Array<{ id, text, correct }> }> }
  @Column({ type: 'jsonb', name: 'payload' })
  payload!: any;

  // Whether this block MUST be completed for the lesson to be marked done.
  @Column({ type: 'boolean', name: 'required', default: true })
  required!: boolean;
}
