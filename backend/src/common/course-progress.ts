/**
 * The single definition of "how much of a course has been studied".
 *
 * By convention the LAST module of a course is the final exam ("Módulo 5 —
 * Examen final"), not a lesson: passing it is what issues the DC-3, so it is
 * the step AFTER the content rather than part of it.
 *
 * Three code paths used to compute this independently and disagreed:
 * `/enrollments/me` excluded the exam (4 lessons of 4 => 100%) while the two
 * write paths divided by every module (4 of 5 => 80%). The learner then saw
 * "Progress 80% · Module 1 of 4" on the card next to "all modules to complete"
 * in Mi ruta — BUG-018 and BUG-033, reopened by the client because fixing the
 * read path alone left the written figure wrong.
 *
 * Everything that counts modules for progress must use these helpers so a
 * fourth path cannot drift the same way.
 */

/** The modules that count as course content, i.e. every one but the final exam. */
export function lessonModulesOf<T>(allModulesInPositionOrder: readonly T[]): T[] {
  // slice(0, -1) drops the exam. A single-module course therefore has no
  // content modules and reports 0 of 0 rather than claiming a lesson exists.
  return allModulesInPositionOrder.slice(
    0,
    Math.max(0, allModulesInPositionOrder.length - 1),
  );
}

/**
 * Percentage of course CONTENT completed, 0-100.
 *
 * Callers cap this at 99 until the exam is passed; a course with no content
 * modules reports 100 so an exam-only course is not stuck at 0.
 */
export function contentProgressPct(
  completedLessonCount: number,
  totalLessonCount: number,
): number {
  if (totalLessonCount <= 0) return 100;
  const pct = Math.round((completedLessonCount / totalLessonCount) * 100);
  return Math.max(0, Math.min(100, pct));
}
