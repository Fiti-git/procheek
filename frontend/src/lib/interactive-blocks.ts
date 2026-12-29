/**
 * The block types a learner can actually *do* something with.
 *
 * MUST stay in step with the backend's `INTERACTIVE_BLOCK_TYPES` in
 * `backend/src/common/interactive-blocks.ts`. These two lists drifted apart
 * once already (BUG-056): the player counted only interactive blocks towards
 * the lesson bar while the backend required every block before recording the
 * module as complete, so the bar reached 100% and "Siguiente" unlocked but
 * the next module was refused with "Completa primero el módulo 1".
 *
 * Adding a type to one side only reintroduces that deadlock.
 */
export const INTERACTIVE_BLOCK_TYPES: ReadonlySet<string> = new Set([
  "reveal_card",
  "hotspot",
  "question",
  "ordering",
  "flashcard_deck",
  "matching",
  "scenario",
  "find_hazards",
  "sorting",
  "fill_blank",
  "label_diagram",
  "slider",
  "interactive_video",
]);

export function isInteractiveBlock(blockType: string): boolean {
  return INTERACTIVE_BLOCK_TYPES.has(blockType);
}
