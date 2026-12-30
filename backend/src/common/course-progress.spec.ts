import { lessonModulesOf, contentProgressPct } from './course-progress';

const mods = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i + 1}`, position: i + 1 }));

describe('course progress denominator', () => {
  it('excludes the final exam from the content modules', () => {
    // Production shape: 5 modules, the 5th being "Módulo 5 — Examen final".
    const lessons = lessonModulesOf(mods(5));
    expect(lessons).toHaveLength(4);
    expect(lessons.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  it('reports 100% when every lesson is done, not 80%', () => {
    // The exact figure the client reopened BUG-018 over: 4 lessons complete in
    // a 5-module course read 80% on the card and 100% in Mi ruta.
    const total = lessonModulesOf(mods(5)).length;
    expect(contentProgressPct(4, total)).toBe(100);
  });

  it('matches the card at each step of a 5-module course', () => {
    const total = lessonModulesOf(mods(5)).length;
    expect([0, 1, 2, 3, 4].map((d) => contentProgressPct(d, total))).toEqual([
      0, 25, 50, 75, 100,
    ]);
  });

  it('treats a course with only an exam as having no content', () => {
    expect(lessonModulesOf(mods(1))).toHaveLength(0);
    // 0 of 0 reports 100 rather than dividing by zero or sticking at 0.
    expect(contentProgressPct(0, 0)).toBe(100);
  });

  it('handles an empty course without throwing', () => {
    expect(lessonModulesOf([])).toHaveLength(0);
  });

  it('never returns a percentage outside 0-100', () => {
    expect(contentProgressPct(9, 4)).toBe(100);
    expect(contentProgressPct(-1, 4)).toBe(0);
  });
});
