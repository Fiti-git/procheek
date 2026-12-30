/**
 * Shared formatting rules for every PROCHECK report export (Summary CSV,
 * Courses CSV, Learners CSV and the PDF).
 *
 * These live here, outside the analytics controller, so a new export cannot
 * quietly drift from the ones that already exist — which is exactly how
 * BUG-048 (UTC dates in the Learners CSV), BUG-053 (the same defect in the
 * PDF) and BUG-052 (revoked certificates counted in the exports but not on
 * the dashboard) happened.
 */

/** The product timezone. Mirrors the `timezone` default on the users table. */
export const MX_TZ = 'America/Mexico_City';

/**
 * Dates for Mexican users: `2026-12-16 11:39` in America/Mexico_City, which
 * Excel recognises as a date. Raw `Date.toString()` rendered UTC, six hours
 * ahead of what the client saw on the clock (BUG-048 / BUG-053).
 */
export function formatMxDateTime(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('es-MX', {
    timeZone: MX_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  // Intl renders midnight as "24" in some ICU builds; normalise it.
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}`;
}

/**
 * Long form for the PDF cover line: `24 de diciembre de 2026, 12:44`, in
 * Mexico City time. Same instant as `formatMxDateTime`, friendlier wording.
 */
export function formatMxDateTimeLong(value: Date | string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: MX_TZ,
    dateStyle: 'long',
    timeStyle: 'short',
    hour12: false,
  }).format(d);
}

/**
 * True when a cell carries no information: blank, or a numeric zero.
 *
 * A column where every row is "empty" by this rule is a column the client
 * cannot act on, so the exports leave it out entirely instead of shipping a
 * wall of zeros or "Sin datos" (BUG-050).
 */
export function isBlankCell(v: unknown): boolean {
  if (v == null || v === '') return true;
  if (typeof v === 'number') return v === 0 || Number.isNaN(v);
  return false;
}

/** True when no row in `rows` has a meaningful value for `key`. */
export function isEmptyColumn(
  rows: Array<Record<string, unknown>>,
  key: string,
): boolean {
  return rows.every((r) => isBlankCell(r[key]));
}

/**
 * Whether the video / watch-time figures carry any real data.
 *
 * Video tracking is optional per course, so on most tenants these columns are
 * empty or all-zero. When that is the case every export hides them rather
 * than printing "Sin datos" or a column of 0s (BUG-050). One predicate, so
 * the Summary CSV, the Courses CSV, the Learners CSV and the PDF agree.
 */
export function hasWatchData(input: {
  overviewAvgWatchPct?: number | null;
  courseAvgWatchPcts?: Array<number | null | undefined>;
  learnerWatchSecs?: Array<number | null | undefined>;
}): boolean {
  if (!isBlankCell(input.overviewAvgWatchPct ?? null)) return true;
  if ((input.courseAvgWatchPcts ?? []).some((v) => !isBlankCell(v ?? null))) {
    return true;
  }
  if ((input.learnerWatchSecs ?? []).some((v) => !isBlankCell(v ?? null))) {
    return true;
  }
  return false;
}

/**
 * The single definition of "a certificate that still counts".
 *
 * A revoked certificate is no longer valid evidence of compliance, so it is
 * excluded everywhere a certificate total is reported: the Reports dashboard,
 * the Summary CSV, the Learners CSV and the PDF. Qualify it with the table
 * alias when the query joins, e.g. `VALID_CERTIFICATE_SQL('cert')`.
 *
 * Exports used to count every row and so reported 9 where the dashboard said
 * 7 (BUG-052).
 */
export const VALID_CERTIFICATE_SQL = (alias = ''): string =>
  `${alias ? `${alias}.` : ''}revoked_at IS NULL`;

/** The complement: certificates that were revoked, reported in their own column. */
export const REVOKED_CERTIFICATE_SQL = (alias = ''): string =>
  `${alias ? `${alias}.` : ''}revoked_at IS NOT NULL`;
