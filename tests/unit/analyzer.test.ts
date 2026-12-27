import { describe, expect, it } from 'vitest';
import { analyzeSheet } from '../../src/core/analyzer';
import { buildSampleWorkbook } from '../../src/core/sample';
import { DEFAULT_CLEAN_OPTIONS, type ParsedSheet, cellKey } from '../../src/core/types';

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

describe('analyzeSheet', () => {
  it('detects duplicate groups with trim, case-insensitive, and keep-first/last rules', () => {
    const sheet = makeSheet(
      ['ID', 'Name'],
      [
        ['ORD-1', 'Alice'],
        ['  ord-1 ', 'ALICE'],
        ['ORD-2', 'Bob'],
        ['', ''],
        ['\uFEFF', '   '],
        ['ORD-1', 'Alice'],
      ],
    );

    const keepFirst = analyzeSheet(sheet, {
      ...DEFAULT_CLEAN_OPTIONS,
      duplicateStrategy: 'first',
      duplicateCaseInsensitive: true,
      duplicateTrimBeforeMatch: true,
    });
    expect(keepFirst.duplicateGroups).toHaveLength(1);
    expect(keepFirst.duplicateGroups[0]).toEqual({
      groupId: 1,
      rowIndices: [0, 1, 5],
      keptRowIndex: 0,
      removedRowIndices: [1, 5],
    });
    expect(keepFirst.emptyRowIndices).toEqual([3, 4]);
    expect(keepFirst.summary.duplicateRowCount).toBe(3);
    expect(keepFirst.summary.duplicateRemovedCount).toBe(2);

    const keepLast = analyzeSheet(sheet, {
      ...DEFAULT_CLEAN_OPTIONS,
      duplicateStrategy: 'last',
      duplicateCaseInsensitive: false,
      duplicateTrimBeforeMatch: false,
    });
    expect(keepLast.duplicateGroups).toHaveLength(1);
    expect(keepLast.duplicateGroups[0]).toEqual({
      groupId: 1,
      rowIndices: [0, 5],
      keptRowIndex: 5,
      removedRowIndices: [0],
    });
  });

  it('prevents length-prefix collisions in duplicate row signatures', () => {
    const sheet = makeSheet(
      ['A', 'B'],
      [
        ['a\u0000b', 'c'],
        ['a', 'b\u0000c'],
        ['1:x', 'y'],
        ['1', 'x:y'],
      ],
    );
    const analysis = analyzeSheet(sheet, DEFAULT_CLEAN_OPTIONS);
    expect(analysis.duplicateGroups).toHaveLength(0);
    expect(analysis.summary.duplicateRowCount).toBe(0);
  });

  it('distinguishes completely empty vs header-only empty columns', () => {
    const sheet = makeSheet(
      ['ID', '', 'Legacy'],
      [
        ['1', '', ''],
        ['2', '', '\u200B'],
      ],
    );
    const analysis = analyzeSheet(sheet, DEFAULT_CLEAN_OPTIONS);
    expect(analysis.emptyColumnIndices).toEqual([1, 2]);
    expect(analysis.columns[1]?.isEmpty).toBe(true);
    expect(analysis.columns[1]?.isCompletelyEmpty).toBe(true);
    expect(analysis.columns[2]?.isEmpty).toBe(true);
    expect(analysis.columns[2]?.isCompletelyEmpty).toBe(false);
  });

  it('counts trailing vs total whitespace, mixed dates, and formula risks', () => {
    const sheet = makeSheet(
      ['Name', 'Date', 'Note'],
      [
        ['  Alice', '2026-10-04', 'ok'],
        ['Bob  ', '10/14/2026', '=SUM(A1)'],
        ['Carl\u00A0Jr ', 'TBD', '-42.50'],
      ],
    );
    const analysis = analyzeSheet(sheet, DEFAULT_CLEAN_OPTIONS);
    expect(analysis.summary.whitespaceCellCount).toBe(3);
    expect(analysis.summary.trailingWhitespaceCellCount).toBe(2);
    expect(analysis.summary.mixedDateColumnCount).toBe(1);
    expect(analysis.summary.dateCellsToNormalize).toBe(1);
    expect(analysis.summary.unparseableDateCells).toBe(1);
    expect(analysis.summary.formulaRiskCellCount).toBe(1);
    expect(analysis.formulaRiskCells.has(cellKey(1, 2))).toBe(true);
    expect(analysis.rows[1]?.hasFormulaRisk).toBe(true);
    expect(analysis.rows[2]?.hasUnparseableDate).toBe(true);
    expect(analysis.rows[2]?.hasFormulaRisk).toBe(false);
  });

  it('validates the built-in sample workbook sanity invariants', () => {
    const wb = buildSampleWorkbook();
    const sheet = wb.sheets[0]!;
    const analysis = analyzeSheet(sheet, DEFAULT_CLEAN_OPTIONS);

    expect(sheet.rows).toHaveLength(32);
    expect(sheet.headers).toHaveLength(9);
    expect(analysis.duplicateGroups).toHaveLength(3);
    expect(analysis.summary.duplicateRemovedCount).toBe(3);
    expect(analysis.mixedDateColumnIndices).toEqual([3]);
    expect(analysis.columns[3]?.dateReport.resolvedOrder).toBe('mdy');
    expect(analysis.summary.unparseableDateCells).toBe(1);
    expect(analysis.summary.whitespaceCellCount).toBeGreaterThan(0);
    expect(analysis.summary.emptyColumnCount).toBe(2);
    expect(analysis.summary.emptyRowCount).toBe(2);
    expect(analysis.summary.formulaRiskCellCount).toBe(1);
  });
});
