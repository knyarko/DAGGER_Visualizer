import { describe, expect, it } from 'vitest';
import { computeTimeRange, nodeClock, nodeEventDate } from './timeline';

// The DAGGER pipeline writes an unknown event date as zero-filled strings:
// year "0000", month "00", day "00". The Ukraine dataset has 1,992 triplets
// like this and no real dates at all.
const UNDATED_DAGGER_RECORD = {
  year: '0000', month: '00', day: '00', hour: '00', minute: '', second: '',
  timezone: '', date: '', timestamp: '',
};

describe('undated records (year 0000)', () => {
  it('treats a zero year as no date', () => {
    expect(nodeEventDate(UNDATED_DAGGER_RECORD)).toBeNull();
  });

  it('reads no clock from a zero year, as a string or a number', () => {
    expect(nodeClock({ year: '0000' })).toBeNull();
    expect(nodeClock({ year: 0 })).toBeNull();
  });

  it('falls back to a parseable date string when the year is zero', () => {
    const rec = { ...UNDATED_DAGGER_RECORD, date: '2022-03-23' };
    expect(nodeEventDate(rec)).toBe(Date.parse('2022-03-23'));
  });

  it('offers no timeline when every record is undated', () => {
    const byId = new Map<string, Record<string, unknown>>([
      ['a', UNDATED_DAGGER_RECORD],
      ['b', { ...UNDATED_DAGGER_RECORD }],
    ]);
    expect(computeTimeRange(byId).hasDates).toBe(false);
  });
});

describe('dated records (unchanged behaviour)', () => {
  it('still resolves a real year, month and day in local time', () => {
    const rec = { year: '2022', month: '03', day: '23' };
    expect(nodeEventDate(rec)).toBe(new Date(2022, 2, 23).getTime());
  });

  it('still builds a dated range when at least one record has a date', () => {
    const byId = new Map<string, Record<string, unknown>>([
      ['a', UNDATED_DAGGER_RECORD],
      ['b', { year: '2022', month: '03', day: '23' }],
    ]);
    const range = computeTimeRange(byId);
    expect(range.hasDates).toBe(true);
    expect(range.min).toBe(new Date(2022, 2, 23).getTime());
  });
});
