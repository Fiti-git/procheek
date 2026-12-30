import { COURSE_TIERS } from './dto/create-course.dto';

/**
 * These pin the course-level contract against the levels that actually exist
 * in production. NOM-009, NOM-033 and NOM-161 are stored as 'intermedio';
 * COURSE_TIERS once listed only basico/complementario, so @IsIn rejected
 * creating a course at that level, and the admin form's two-option <select>
 * silently rewrote it on save (BUG-058).
 */
describe('course tiers', () => {
  it('accepts every level present in production data', () => {
    for (const tier of ['basico', 'intermedio', 'complementario']) {
      expect(COURSE_TIERS as unknown as string[]).toContain(tier);
    }
  });

  it('still rejects an unknown level', () => {
    expect(COURSE_TIERS as unknown as string[]).not.toContain('avanzado');
  });
});
