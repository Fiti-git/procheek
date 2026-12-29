import {
  INTERACTIVE_BLOCK_TYPES,
  isInteractiveBlock,
} from './interactive-blocks';

/**
 * BUG-056 was a drift bug: the lesson player and the completion rule
 * disagreed about which blocks count. These tests pin the contract.
 */
describe('interactive block types (BUG-056)', () => {
  it('treats answerable blocks as interactive', () => {
    for (const t of [
      'question',
      'flashcard_deck',
      'reveal_card',
      'ordering',
      'matching',
      'scenario',
      'find_hazards',
      'sorting',
      'fill_blank',
      'label_diagram',
      'slider',
      'interactive_video',
      'hotspot',
    ]) {
      expect(isInteractiveBlock(t)).toBe(true);
    }
  });

  it('does NOT treat passive blocks as interactive', () => {
    // The player never posts a completion for these, so counting them towards
    // module completion deadlocks the learner.
    for (const t of ['text', 'callout', 'image', 'video', 'divider']) {
      expect(isInteractiveBlock(t)).toBe(false);
    }
  });

  it('matches the production shape of NOM-033 Module 1', () => {
    // 6 required blocks, only 3 of which a learner can act on. Before the fix
    // the backend demanded all 6 and no learner could ever pass the module.
    const live = [
      'text',
      'text',
      'reveal_card',
      'callout',
      'question',
      'flashcard_deck',
    ];
    const gating = live.filter(isInteractiveBlock);
    expect(live).toHaveLength(6);
    expect(gating).toEqual(['reveal_card', 'question', 'flashcard_deck']);
  });

  it('is a non-empty frozen-ish contract', () => {
    expect(INTERACTIVE_BLOCK_TYPES.size).toBeGreaterThan(10);
  });
});
