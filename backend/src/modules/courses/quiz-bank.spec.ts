import {
  GENERIC_QUIZ,
  QUIZ_BY_CODE,
  getQuizForCode,
  normalizeNomCode,
  toPublicQuiz,
} from './quiz-bank';

/**
 * BUG-044: every course fell through to GENERIC_QUIZ, so the NOM-017 (EPP)
 * exam asked what "DC-3" stands for and shared question 1 with NOM-002. These
 * tests pin the selection AND the shape, so a future edit cannot silently
 * reintroduce a generic exam or an exam that leaks `correctIndex`.
 */
describe('quiz-bank', () => {
  const codes = Object.keys(QUIZ_BY_CODE);

  it('has a bank for every NOM the catalogue sells a course for', () => {
    expect(codes).toEqual(
      expect.arrayContaining([
        'NOM-001',
        'NOM-002',
        'NOM-009',
        'NOM-017',
        'NOM-033',
        'NOM-161',
      ]),
    );
  });

  it.each(codes)('%s has 10 questions, so 9 correct is the 90% pass mark', (code) => {
    expect(QUIZ_BY_CODE[code]).toHaveLength(10);
  });

  it.each(codes)('%s has unique question ids and 4 options each', (code) => {
    const bank = QUIZ_BY_CODE[code];
    expect(new Set(bank.map((q) => q.id)).size).toBe(bank.length);
    for (const q of bank) {
      expect(q.options).toHaveLength(4);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThanOrEqual(3);
      // The right answer must actually be one of the options shown.
      expect(typeof q.options[q.correctIndex]).toBe('string');
      expect(q.options[q.correctIndex].length).toBeGreaterThan(0);
    }
  });

  it('asks a different question 1 per standard (the reported symptom)', () => {
    const firsts = codes.map((c) => QUIZ_BY_CODE[c][0].text);
    expect(new Set(firsts).size).toBe(firsts.length);
    expect(QUIZ_BY_CODE['NOM-017'][0].text).not.toBe(
      QUIZ_BY_CODE['NOM-002'][0].text,
    );
  });

  it('keeps the generic DC-3/STPS questions out of the per-NOM banks', () => {
    const genericTexts = new Set(GENERIC_QUIZ.map((q) => q.text));
    for (const code of codes) {
      for (const q of QUIZ_BY_CODE[code]) {
        expect(genericTexts.has(q.text)).toBe(false);
      }
    }
  });

  describe('normalizeNomCode', () => {
    it.each([
      ['NOM-017', 'NOM-017'],
      ['NOM-017-STPS', 'NOM-017'],
      ['NOM-017-STPS-2008', 'NOM-017'],
      ['nom-9', 'NOM-009'],
      ['NOM 002', 'NOM-002'],
    ])('%s resolves to %s', (input, expected) => {
      expect(normalizeNomCode(input)).toBe(expected);
    });

    it('returns null when there is no NOM number', () => {
      expect(normalizeNomCode('FREE-8854')).toBeNull();
      expect(normalizeNomCode(null)).toBeNull();
      expect(normalizeNomCode(undefined)).toBeNull();
    });
  });

  describe('getQuizForCode', () => {
    it('selects the course-specific bank however the code is spelled', () => {
      for (const code of ['NOM-017', 'NOM-017-STPS', 'NOM-017-STPS-2008']) {
        expect(getQuizForCode(code)).toBe(QUIZ_BY_CODE['NOM-017']);
      }
    });

    it('falls back to the generic bank for a course with no NOM bank', () => {
      expect(getQuizForCode('FREE-8854')).toBe(GENERIC_QUIZ);
      expect(getQuizForCode(null)).toBe(GENERIC_QUIZ);
    });
  });

  it('never exposes correctIndex over HTTP', () => {
    for (const code of codes) {
      const pub = toPublicQuiz(QUIZ_BY_CODE[code]);
      for (const q of pub.questions) {
        expect(q).not.toHaveProperty('correctIndex');
      }
    }
  });
});
