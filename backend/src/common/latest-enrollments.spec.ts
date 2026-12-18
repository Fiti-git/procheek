import { latestEnrollmentPerCourse } from './latest-enrollments';

const row = (
  courseId: string,
  status: string,
  enrolledAt: string,
  progressPct = 0,
) => ({ courseId, status, enrolledAt: new Date(enrolledAt), progressPct });

describe('latestEnrollmentPerCourse', () => {
  it('returns one row per course', () => {
    const out = latestEnrollmentPerCourse([
      row('nom-009', 'completed', '2026-01-01', 100),
      row('nom-009', 'active', '2026-06-01', 0),
      row('nom-002', 'completed', '2026-02-01', 100),
    ]);
    expect(out).toHaveLength(2);
    expect(new Set(out.map((r) => r.courseId))).toEqual(
      new Set(['nom-009', 'nom-002']),
    );
  });

  it('prefers an active recertification over the completed original', () => {
    const [picked] = latestEnrollmentPerCourse([
      row('nom-009', 'completed', '2026-01-01', 100),
      row('nom-009', 'active', '2026-06-01', 20),
    ]);
    expect(picked.status).toBe('active');
    expect(picked.progressPct).toBe(20);
  });

  it('prefers completed over cancelled/expired rows', () => {
    const [picked] = latestEnrollmentPerCourse([
      row('nom-017', 'cancelled', '2026-07-01'),
      row('nom-017', 'completed', '2026-03-01', 100),
    ]);
    expect(picked.status).toBe('completed');
  });

  it('breaks ties on the most recent enrolment', () => {
    const [picked] = latestEnrollmentPerCourse([
      row('nom-001', 'active', '2026-01-01', 10),
      row('nom-001', 'active', '2026-05-01', 80),
    ]);
    expect(picked.progressPct).toBe(80);
  });

  it('leaves a single-row list untouched', () => {
    const rows = [row('nom-001', 'active', '2026-01-01', 40)];
    expect(latestEnrollmentPerCourse(rows)).toEqual(rows);
  });

  it('handles an empty list', () => {
    expect(latestEnrollmentPerCourse([])).toEqual([]);
  });
});
