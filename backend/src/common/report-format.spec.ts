import {
  MX_TZ,
  REVOKED_CERTIFICATE_SQL,
  VALID_CERTIFICATE_SQL,
  formatMxDateTime,
  formatMxDateTimeLong,
  hasWatchData,
  isBlankCell,
  isEmptyColumn,
} from './report-format';

describe('report timestamps are Mexico City local time (BUG-048 / BUG-053)', () => {
  it('renders the short CSV form six hours behind UTC', () => {
    // 18:44 UTC is 12:44 in Mexico City (CST, UTC-6).
    expect(formatMxDateTime(new Date('2026-12-24T18:44:00Z'))).toBe(
      '2026-12-24 12:44',
    );
  });

  it('renders the long PDF form at the same local hour, not UTC', () => {
    const long = formatMxDateTimeLong(new Date('2026-12-24T18:44:00Z'));
    // The client saw "6:44 p.m." here while their clock read 12:44 p.m.
    expect(long).toContain('24 de diciembre de 2026');
    expect(long).toContain('12:44');
    expect(long).not.toContain('18:44');
  });

  it('short and long forms describe the same instant', () => {
    const d = new Date('2026-12-19T08:05:00Z');
    expect(formatMxDateTime(d)).toBe('2026-12-19 02:05');
    expect(formatMxDateTimeLong(d)).toContain('02:05');
  });

  it('crosses the date boundary in local time, not UTC', () => {
    // 02:30 UTC on the 25th is still 20:30 on the 24th in Mexico City.
    expect(formatMxDateTime(new Date('2026-12-25T02:30:00Z'))).toBe(
      '2026-12-24 20:30',
    );
  });

  it('accepts ISO strings and rejects nonsense without throwing', () => {
    expect(formatMxDateTime('2026-12-24T18:44:00Z')).toBe('2026-12-24 12:44');
    expect(formatMxDateTime('not a date')).toBe('');
    expect(formatMxDateTimeLong('not a date')).toBe('');
  });

  it('uses the product timezone', () => {
    expect(MX_TZ).toBe('America/Mexico_City');
  });
});

describe('empty column detection (BUG-050)', () => {
  it('treats blanks, nulls and numeric zeros as empty', () => {
    expect(isBlankCell(null)).toBe(true);
    expect(isBlankCell(undefined)).toBe(true);
    expect(isBlankCell('')).toBe(true);
    expect(isBlankCell(0)).toBe(true);
    expect(isBlankCell(Number.NaN)).toBe(true);
  });

  it('keeps real values, including the string "0" and false', () => {
    expect(isBlankCell(1)).toBe(false);
    expect(isBlankCell('Sin datos')).toBe(false);
    expect(isBlankCell(false)).toBe(false);
  });

  it('flags a column that is zero in every row', () => {
    const rows = [{ visto: 0 }, { visto: 0 }, { visto: 0 }];
    expect(isEmptyColumn(rows, 'visto')).toBe(true);
  });

  it('keeps a column where a single row has data', () => {
    const rows = [{ visto: 0 }, { visto: 42 }];
    expect(isEmptyColumn(rows, 'visto')).toBe(false);
  });
});

describe('hasWatchData (BUG-050)', () => {
  it('is false when nothing anywhere was tracked', () => {
    expect(
      hasWatchData({
        overviewAvgWatchPct: null,
        courseAvgWatchPcts: [null, null],
        learnerWatchSecs: [0, 0, 0],
      }),
    ).toBe(false);
  });

  it('is false for an all-zero watch column, not just a null one', () => {
    expect(hasWatchData({ learnerWatchSecs: [0, 0] })).toBe(false);
    expect(hasWatchData({ courseAvgWatchPcts: [0, 0] })).toBe(false);
    expect(hasWatchData({ overviewAvgWatchPct: 0 })).toBe(false);
  });

  it('is true as soon as any course or learner has real watch time', () => {
    expect(hasWatchData({ learnerWatchSecs: [0, 120] })).toBe(true);
    expect(hasWatchData({ courseAvgWatchPcts: [null, 65] })).toBe(true);
    expect(hasWatchData({ overviewAvgWatchPct: 78 })).toBe(true);
  });

  it('is false for an empty report', () => {
    expect(hasWatchData({})).toBe(false);
  });
});

describe('valid certificate predicate (BUG-052)', () => {
  it('is one definition shared by the dashboard and the exports', () => {
    expect(VALID_CERTIFICATE_SQL()).toBe('revoked_at IS NULL');
    expect(VALID_CERTIFICATE_SQL('cert')).toBe('cert.revoked_at IS NULL');
    expect(REVOKED_CERTIFICATE_SQL()).toBe('revoked_at IS NOT NULL');
    expect(REVOKED_CERTIFICATE_SQL('cert')).toBe('cert.revoked_at IS NOT NULL');
  });
});
