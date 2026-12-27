import { describe, expect, it } from 'vitest';
import { analyzeSheet } from '../../src/core/analyzer';
import { cleanSheet } from '../../src/core/cleaner';
import { buildSampleWorkbook } from '../../src/core/sample';
import {
  type CleanOptions,
  DEFAULT_CLEAN_OPTIONS,
  type ParsedSheet,
  cellKey,
} from '../../src/core/types';

const ALL_OFF: CleanOptions = {
  ...DEFAULT_CLEAN_OPTIONS,
  removeDuplicates: false,
  normalizeDates: false,
  trimWhitespace: false,
  collapseInternalWhitespace: false,
  dropEmptyColumns: false,
  dropEmptyRows: false,
  neutralizeFormulas: false,
};

function makeSheet(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): ParsedSheet {
  return {
    name: 'Test',
    headers,
    headerPresent: headers.map((h) => h.trim().length > 0),
    rows,
    cellMeta: new Map(),
    detectedDelimiter: ',',
    hadBom: false,
    lineEnding: '\n',
  };
}

describe('cleanSheet', () => {
  it('never mutates the original sheet', () => {
    const rawRows = [
      ['  Alice  ', '10/14/2026', '=1+1'],
      ['  Alice  ', '10/14/2026', '=1+1'],
      ['Bob', '2026-10-15', 'safe'],
    ];
    const snapshot = structuredClone(rawRows);
    const sheet = makeSheet(['Name', 'Date', 'Note'], rawRows);
    const analysis = analyzeSheet(sheet, DEFAULT_CLEAN_OPTIONS);

    cleanSheet(sheet, analysis, {
      ...DEFAULT_CLEAN_OPTIONS,
      neutralizeFormulas: true,
    });

    expect(sheet.rows).toEqual(snapshot);
    expect(sheet.headers).toEqual(['Name', 'Date', 'Note']);
  });

  it('produces zero changes when all cleaning toggles are off', () => {
    const sheet = buildSampleWorkbook().sheets[0]!;
    const analysis = analyzeSheet(sheet, ALL_OFF);
    const cleaned = cleanSheet(sheet, analysis, ALL_OFF);

    expect(cleaned.stats.totalChanges).toBe(0);
    expect(cleaned.stats.rowsAfter).toBe(sheet.rows.length);
    expect(cleaned.stats.colsAfter).toBe(sheet.headers.length);
    expect(cleaned.cellDiffs.size).toBe(0);
    expect(cleaned.sampleChanges).toEqual([]);
  });

  it('cleans the sample workbook with exact non-double-counted stats', () => {
    const sheet = buildSampleWorkbook().sheets[0]!;
    const opts: CleanOptions = {
      ...DEFAULT_CLEAN_OPTIONS,
      neutralizeFormulas: true,
    };
    const analysis = analyzeSheet(sheet, opts);
    const cleaned = cleanSheet(sheet, analysis, opts);

    expect(cleaned.stats.rowsBefore).toBe(32);
    expect(cleaned.stats.rowsAfter).toBe(27);
    expect(cleaned.stats.colsBefore).toBe(9);
    expect(cleaned.stats.colsAfter).toBe(7);
    expect(cleaned.stats.duplicatesRemoved).toBe(3);
    expect(cleaned.stats.emptyRowsRemoved).toBe(2);
    expect(cleaned.stats.emptyColsRemoved).toBe(2);
    expect(cleaned.stats.formulasNeutralized).toBe(1);
    expect(cleaned.stats.totalChanges).toBe(
      cleaned.stats.duplicatesRemoved +
        cleaned.stats.emptyRowsRemoved +
        cleaned.stats.emptyColsRemoved +
        cleaned.cellDiffs.size,
    );
  });

  it('records combined whitespace + date and whitespace + formula diff reasons without double counting', () => {
    const sheet = makeSheet(
      ['Date', 'Formula'],
      [
        [' 10/14/2026 ', '  =SUM(A1)  '],
        ['2026-10-15', 'ok'],
        [' 2026-10-16 ', '  hello   world  '],
      ],
    );
    const opts: CleanOptions = {
      ...DEFAULT_CLEAN_OPTIONS,
      collapseInternalWhitespace: true,
      neutralizeFormulas: true,
    };
    const analysis = analyzeSheet(sheet, opts);
    const cleaned = cleanSheet(sheet, analysis, opts);

    expect(cleaned.cellDiffs.get(cellKey(0, 0))).toEqual({
      rowIndex: 0,
      colIndex: 0,
      before: ' 10/14/2026 ',
      after: '2026-10-14',
      reasons: ['whitespace', 'date'],
    });
    expect(cleaned.cellDiffs.get(cellKey(0, 1))).toEqual({
      rowIndex: 0,
      colIndex: 1,
      before: '  =SUM(A1)  ',
      after: "'=SUM(A1)",
      reasons: ['whitespace', 'formula'],
    });
    expect(cleaned.cellDiffs.get(cellKey(2, 0))?.reasons).toEqual(['whitespace']);
    expect(cleaned.cellDiffs.get(cellKey(2, 1))?.after).toBe('hello world');

    expect(cleaned.stats.cellsTrimmed).toBe(4);
    expect(cleaned.stats.datesNormalized).toBe(1);
    expect(cleaned.stats.formulasNeutralized).toBe(1);
    expect(cleaned.stats.totalChanges).toBe(4);
  });

  it('caps sampleChanges at 40 entries while keeping full cellDiffs map', () => {
    const rows = Array.from({ length: 60 }, (_, i) => [`  item-${i}  `]);
    const sheet = makeSheet(['Label'], rows);
    const analysis = analyzeSheet(sheet, DEFAULT_CLEAN_OPTIONS);
    const cleaned = cleanSheet(sheet, analysis, DEFAULT_CLEAN_OPTIONS);

    expect(cleaned.cellDiffs.size).toBe(60);
    expect(cleaned.sampleChanges).toHaveLength(40);
    expect(cleaned.stats.totalChanges).toBe(60);
  });
});
