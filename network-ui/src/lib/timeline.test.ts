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

// QA round 1. Once a zero year falls through to the string fallback, the
// fallback has to read DAGGER's own formats correctly.
describe('the date-string fallback for undated DAGGER records', () => {
  it('reads the day-first date format the pipeline writes (DEF-T1.2-1)', () => {
    const day = new Date(2017, 7, 5).getTime(); // 5 August 2017, local midnight
    expect(nodeEventDate({ ...UNDATED_DAGGER_RECORD, date: '05/08/2017' })).toBe(day);
    expect(nodeEventDate({ ...UNDATED_DAGGER_RECORD, date: '27/08/2017' })).toBe(new Date(2017, 7, 27).getTime());
    expect(nodeEventDate({ ...UNDATED_DAGGER_RECORD, date: '27.08.2017' })).toBe(new Date(2017, 7, 27).getTime());
  });

  it('rejects a day-first date that is not a real day', () => {
    expect(nodeEventDate({ ...UNDATED_DAGGER_RECORD, date: '31/02/2017' })).toBeNull();
  });

  it('does not use the access timestamp as an event date (DEF-T1.2-2)', () => {
    expect(nodeEventDate({ ...UNDATED_DAGGER_RECORD, timestamp: '2023-10-11T14:25:37Z' })).toBeNull();
  });

  it('still reads a timestamp for a record with no year field at all, as before', () => {
    expect(nodeEventDate({ timestamp: '2023-10-11T14:25:37Z' })).toBe(Date.parse('2023-10-11T14:25:37Z'));
  });
});

// QA round 2 (DEF-T1.2-3): for an undated DAGGER record, a `date` that is not
// day-first must never be guessed month-first by Date.parse.
describe('the date fallback never guesses month-first', () => {
  const at = (date: string) => nodeEventDate({ ...UNDATED_DAGGER_RECORD, date });

  it('reads a day-first date with a time of day', () => {
    expect(at('05/08/2017 14:30')).toBe(new Date(2017, 7, 5, 14, 30).getTime());
    expect(at('05/08/2017 14:30:15')).toBe(new Date(2017, 7, 5, 14, 30, 15).getTime());
  });

  it('leaves the record undated for shapes it cannot read safely', () => {
    for (const date of ['05/08/2017 GMT', '05/08/17', '05/13/2017', '05/08/0000', '05/08/2017 25:00']) {
      expect(at(date)).toBeNull();
    }
  });

  it('still reads an ISO date', () => {
    expect(at('2022-03-23')).toBe(Date.parse('2022-03-23'));
    expect(at('2022-03-23T10:00:00Z')).toBe(Date.parse('2022-03-23T10:00:00Z'));
  });
});

// QA round 3 (DEF-T1.2-4).
it('never dates an undated record to year 0 through an ISO date', () => {
  expect(nodeEventDate({ ...UNDATED_DAGGER_RECORD, date: '0000-01-01' })).toBeNull();
  expect(nodeEventDate({ ...UNDATED_DAGGER_RECORD, date: '0000-01-01T00:00:00Z' })).toBeNull();
});
