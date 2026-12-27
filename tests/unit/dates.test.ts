import { describe, expect, it } from 'vitest';
import {
  analyzeDateColumn,
  excelSerialToIso,
  formatIsoDate,
  isLeapYear,
  isValidCalendarDate,
} from '../../src/core/dates';
import { cellKey, type ParsedCellMeta } from '../../src/core/types';

describe('isLeapYear and isValidCalendarDate', () => {
  it('evaluates Gregorian leap year rules accurately', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
  });

  it('validates calendar dates including month lengths and bounds', () => {
    expect(isValidCalendarDate(2024, 2, 29)).toBe(true);
    expect(isValidCalendarDate(2026, 2, 29)).toBe(false);
    expect(isValidCalendarDate(1900, 2, 29)).toBe(false);
    expect(isValidCalendarDate(2000, 2, 29)).toBe(true);
    expect(isValidCalendarDate(2026, 4, 30)).toBe(true);
    expect(isValidCalendarDate(2026, 4, 31)).toBe(false);
    expect(isValidCalendarDate(2026, 12, 31)).toBe(true);
    expect(isValidCalendarDate(2026, 13, 1)).toBe(false);
    expect(isValidCalendarDate(2026, 0, 10)).toBe(false);
    expect(isValidCalendarDate(2026, 5, 0)).toBe(false);
    expect(isValidCalendarDate(999, 1, 1)).toBe(false);
    expect(isValidCalendarDate(10000, 1, 1)).toBe(false);
    expect(isValidCalendarDate(2026.5, 1, 1)).toBe(false);
  });
});

describe('excelSerialToIso', () => {
  it('handles Excel 1900 epoch and phantom leap day correctly', () => {
    expect(excelSerialToIso(1)).toBe('1900-01-01');
    expect(excelSerialToIso(59)).toBe('1900-02-28');
    expect(excelSerialToIso(60)).toBeNull();
    expect(excelSerialToIso(61)).toBe('1900-03-01');
    expect(excelSerialToIso(46023)).toBe('2026-01-01');
    expect(excelSerialToIso(46023.75)).toBe('2026-01-01');
  });

  it('rejects non-finite and out-of-range serial numbers', () => {
    expect(excelSerialToIso(0)).toBeNull();
    expect(excelSerialToIso(-10)).toBeNull();
    expect(excelSerialToIso(2_958_466)).toBeNull();
    expect(excelSerialToIso(Number.NaN)).toBeNull();
    expect(excelSerialToIso(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('formatIsoDate', () => {
  it('formats ISO strings for all four targets and passes invalid inputs through', () => {
    expect(formatIsoDate('2026-11-05', 'iso')).toBe('2026-11-05');
    expect(formatIsoDate('2026-11-05', 'us')).toBe('11/05/2026');
    expect(formatIsoDate('2026-11-05', 'eu')).toBe('05/11/2026');
    expect(formatIsoDate('2026-11-05', 'dmy-short')).toBe('05 Nov 2026');
    expect(formatIsoDate('not-a-date', 'us')).toBe('not-a-date');
    expect(formatIsoDate('2026-13-05', 'dmy-short')).toBe('2026-13-05');
  });
});

describe('analyzeDateColumn', () => {
  const emptyMeta: ReadonlyMap<string, ParsedCellMeta> = new Map();

  it('flags mixed US, ISO, ISO-datetime, and named date formats', () => {
    const rows = [
      ['2026-10-04'],
      ['10/14/2026'],
      ['Oct 22, 2026'],
      ['5 Nov 2026'],
      ['2026-11-09T14:30:00Z'],
      ['2026 Dec 01'],
      ['TBD'],
      [''],
    ];
    const result = analyzeDateColumn(rows, 0, emptyMeta, 'iso', 'auto');
    expect(result.report.isDateColumn).toBe(true);
    expect(result.report.isMixed).toBe(true);
    expect(result.report.resolvedOrder).toBe('mdy');
    expect(result.report.parsedCount).toBe(6);
    expect(result.report.unparseableCount).toBe(1);
    expect(result.unparseable.has(cellKey(6, 0))).toBe(true);
    expect(result.flags.get(cellKey(1, 0))?.iso).toBe('2026-10-14');
    expect(result.flags.get(cellKey(2, 0))?.iso).toBe('2026-10-22');
    expect(result.flags.get(cellKey(3, 0))?.iso).toBe('2026-11-05');
    expect(result.flags.get(cellKey(4, 0))?.iso).toBe('2026-11-09');
    expect(result.flags.get(cellKey(5, 0))?.iso).toBe('2026-12-01');
  });

  it('resolves pure ambiguous slash dates using one DMY clue without marking mixed', () => {
    const rows = [['04/05/2026'], ['06/07/2026'], ['25/04/2026']];
    const result = analyzeDateColumn(rows, 0, emptyMeta, 'iso', 'auto');
    expect(result.report.isDateColumn).toBe(true);
    expect(result.report.resolvedOrder).toBe('dmy');
    expect(result.report.isMixed).toBe(false);
    expect(result.report.ambiguousCount).toBe(0);
    expect(result.flags.get(cellKey(0, 0))?.iso).toBe('2026-05-04');
    expect(result.flags.get(cellKey(2, 0))?.iso).toBe('2026-04-25');
  });

  it('supports explicit dmy and mdy overrides and detects dash/dot dates', () => {
    const rows = [['04-05-2026'], ['06.07.2026'], ['14-10-2026'], ['10.20.2026']];
    const dmy = analyzeDateColumn(rows, 0, emptyMeta, 'eu', 'dmy');
    expect(dmy.report.resolvedOrder).toBe('dmy');
    expect(dmy.flags.get(cellKey(0, 0))?.iso).toBe('2026-05-04');
    expect(dmy.flags.get(cellKey(0, 0))?.formatted).toBe('04/05/2026');
    expect(dmy.flags.get(cellKey(1, 0))?.iso).toBe('2026-07-06');

    const mdy = analyzeDateColumn(rows, 0, emptyMeta, 'us', 'mdy');
    expect(mdy.report.resolvedOrder).toBe('mdy');
    expect(mdy.flags.get(cellKey(0, 0))?.iso).toBe('2026-04-05');
    expect(mdy.flags.get(cellKey(0, 0))?.formatted).toBe('04/05/2026');
    expect(mdy.flags.get(cellKey(2, 0))?.iso).toBe('2026-10-14');
    expect(mdy.flags.get(cellKey(3, 0))?.iso).toBe('2026-10-20');
  });

  it('marks tie or zero-evidence ambiguous dates as resolvedOrder none and ambiguous true', () => {
    const noEvidence = [['04/05/2026'], ['04/04/2026']];
    const res1 = analyzeDateColumn(noEvidence, 0, emptyMeta, 'iso', 'auto');
    expect(res1.report.resolvedOrder).toBe('none');
    expect(res1.report.ambiguousCount).toBe(1);
    expect(res1.flags.get(cellKey(0, 0))?.ambiguous).toBe(true);
    expect(res1.flags.get(cellKey(1, 0))?.ambiguous).toBe(false);

    const tied = [['25/04/2026'], ['04/25/2026'], ['04/05/2026']];
    const res2 = analyzeDateColumn(tied, 0, emptyMeta, 'iso', 'auto');
    expect(res2.report.resolvedOrder).toBe('none');
    expect(res2.report.isMixed).toBe(true);
    expect(res2.flags.get(cellKey(2, 0))?.ambiguous).toBe(true);
  });

  it('rejects non-date columns and single-date columns', () => {
    const ids = [['1001'], ['1002'], ['1003'], ['1004']];
    expect(analyzeDateColumn(ids, 0, emptyMeta, 'iso', 'auto').report.isDateColumn).toBe(false);

    const singleDate = [['2026-01-01'], ['note'], ['other']];
    expect(analyzeDateColumn(singleDate, 0, emptyMeta, 'iso', 'auto').report.isDateColumn).toBe(
      false,
    );
  });

  it('rejects invalid calendar and datetime values as unparseable', () => {
    const rows = [
      ['2026-01-10'],
      ['2026-02-29'],
      ['2026-03-10T25:00:00Z'],
      ['99/99/2026'],
      ['Foo 10, 2026'],
      ['10 Bar 2026'],
      ['2026 Baz 10'],
      ['2026-04-10'],
      ['2026-05-10'],
      ['2026-06-10'],
      ['2026-07-10'],
      ['2026-08-10'],
      ['2026-09-10'],
      ['2026-10-10'],
      ['2026-11-10'],
      ['2026-12-10'],
      ['2026-12-11'],
    ];
    const result = analyzeDateColumn(rows, 0, emptyMeta, 'iso', 'auto');
    expect(result.report.isDateColumn).toBe(true);
    expect(result.report.unparseableCount).toBe(6);
    expect(result.unparseable.has(cellKey(1, 0))).toBe(true);
    expect(result.unparseable.has(cellKey(2, 0))).toBe(true);
    expect(result.unparseable.has(cellKey(3, 0))).toBe(true);
    expect(result.unparseable.has(cellKey(4, 0))).toBe(true);
    expect(result.unparseable.has(cellKey(5, 0))).toBe(true);
    expect(result.unparseable.has(cellKey(6, 0))).toBe(true);
  });

  it('handles Excel date serial metadata mixed with ISO text dates', () => {
    const rows = [['46023'], ['2026-01-02'], ['46025']];
    const meta = new Map<string, ParsedCellMeta>([
      [cellKey(0, 0), { excelSerial: 46023, isDateSerial: true, numericValue: 46023 }],
      [cellKey(2, 0), { excelSerial: 46025, isDateSerial: true, numericValue: 46025 }],
    ]);
    const result = analyzeDateColumn(rows, 0, meta, 'iso', 'auto');
    expect(result.report.isDateColumn).toBe(true);
    expect(result.report.isMixed).toBe(true);
    expect(result.report.dominantFamily).toBe('excel-serial');
    expect(result.flags.get(cellKey(0, 0))?.iso).toBe('2026-01-01');
    expect(result.flags.get(cellKey(2, 0))?.iso).toBe('2026-01-03');
  });
});
