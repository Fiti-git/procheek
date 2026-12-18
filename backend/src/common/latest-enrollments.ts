/**
 * Collapses a learner's raw enrollment rows down to ONE row per course.
 *
 * A learner can legitimately hold several enrollments for the same course:
 * a completed one plus an `active` recertification (see
 * EnrollmentsService.recertify / create), or a historical cancelled/expired
 * row. Screens that present "my courses" / "my path" as a list of COURSES
 * must not show those rows twice (BUG-019: NOM-009 appeared twice, once
 * pending and once completed, inflating the course count to 5) and must not
 * pick the stale row when deciding what to nudge the learner towards
 * (BUG-033: "NOM-009 is ready to start" next to a card saying "Completed").
 *
 * Selection rule, in order:
 *   1. the most recently enrolled `active` row (a recert in progress is what
 *      the learner is actually working on now), else
 *   2. the most recently completed row, else
 *   3. the most recent row of any status.
 *
 * Progress is always read from the chosen row, which is already scoped to a
 * single userId by the caller's query — never from another user's row.
 */
export interface EnrollmentLike {
  courseId: string;
  status: string;
  progressPct?: number | null;
  enrolledAt?: Date | string | null;
}

function time(v: Date | string | null | undefined): number {
  if (!v) return 0;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
}

export function latestEnrollmentPerCourse<T extends EnrollmentLike>(
  rows: T[],
): T[] {
  const byCourse = new Map<string, T>();

  for (const row of rows) {
    const current = byCourse.get(row.courseId);
    if (!current) {
      byCourse.set(row.courseId, row);
      continue;
    }
    if (preferred(row, current)) byCourse.set(row.courseId, row);
  }

  return Array.from(byCourse.values());
}

function rank(status: string): number {
  if (status === 'active') return 2;
  if (status === 'completed') return 1;
  return 0;
}

function preferred<T extends EnrollmentLike>(candidate: T, current: T): boolean {
  const rc = rank(candidate.status);
  const rr = rank(current.status);
  if (rc !== rr) return rc > rr;
  return time(candidate.enrolledAt) > time(current.enrolledAt);
}
