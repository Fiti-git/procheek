/**
 * The block types a learner can actually *do* something with.
 *
 * This list is the contract between the lesson player and the completion
 * logic, and it exists because the two drifted apart (BUG-056). The player
 * only posts a completion for an interactive block — a passive `text`,
 * `callout` or `image` block is read, not answered, so it never gets a
 * `block_completions` row. The backend, meanwhile, used to require EVERY
 * required block before writing a `ModuleCompletion`.
 *
 * The result was a learner stuck forever: the lesson bar reached 100% and
 * "Siguiente" unlocked, but the module was never recorded as complete, so the
 * sequential-unlock gate (BUG-038/042) refused the next module with
 * "Completa primero el módulo 1". On production, NOM-033 Module 1 has 6
 * required blocks of which only 3 are interactive, so no learner could ever
 * pass it.
 *
 * Keep this in step with the frontend's `INTERACTIVE_BLOCK_TYPES`. Adding a
 * new interactive block type to one side only reintroduces the same deadlock.
 */
export const INTERACTIVE_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'reveal_card',
  'hotspot',
  'question',
  'ordering',
  'flashcard_deck',
  'matching',
  'scenario',
  'find_hazards',
  'sorting',
  'fill_blank',
  'label_diagram',
  'slider',
  'interactive_video',
]);

export function isInteractiveBlock(blockType: string): boolean {
  return INTERACTIVE_BLOCK_TYPES.has(blockType);
}
