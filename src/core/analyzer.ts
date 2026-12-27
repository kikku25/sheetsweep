import { isFormulaInjectionRisk } from '../security/limits';
import { analyzeDateColumn } from './dates';
import { columnIndexToLetter } from './parser';
import {
  cellKey,
  type CleanOptions,
  type ColumnAnalysis,
  type ColumnDateReport,
  type DateCellFlag,
  type DuplicateGroup,
  type ParsedSheet,
  type RowAnalysis,
  type SheetAnalysis,
  type WhitespaceCellFlag,
} from './types';
import { cleanWhitespace, detectWhitespaceIssues, hasNonWhitespaceContent } from './whitespace';

function buildRowSignature(
  row: readonly string[],
  colCount: number,
  trimBeforeMatch: boolean,
  caseInsensitive: boolean,
): string {
  let sig = '';
  for (let c = 0; c < colCount; c++) {
    let cell = row[c] ?? '';
    if (trimBeforeMatch) {
      cell = cleanWhitespace(cell, false);
    }
    if (caseInsensitive) {
      cell = cell.toLowerCase();
    }
    sig += `${cell.length}:${cell}\u0000`;
  }
  return sig;
}

function rowIndexFromCellKey(key: string): number {
  const sep = key.indexOf(':');
  return sep >= 0 ? Number(key.slice(0, sep)) : -1;
}

export function analyzeSheet(sheet: ParsedSheet, options: CleanOptions): SheetAnalysis {
  const startTime = performance.now();
  const rowCount = sheet.rows.length;
  const colCount = sheet.headers.length;

  const nonEmptyCounts = new Int32Array(colCount);
  const whitespaceCounts = new Int32Array(colCount);
  const formulaRiskCounts = new Int32Array(colCount);

  const rowIsEmpty = new Uint8Array(rowCount);
  const rowHasWhitespace = new Uint8Array(rowCount);
  const rowHasDateMismatch = new Uint8Array(rowCount);
  const rowHasUnparseableDate = new Uint8Array(rowCount);
  const rowHasFormulaRisk = new Uint8Array(rowCount);

  const whitespaceFlags = new Map<string, WhitespaceCellFlag>();
  const dateFlags = new Map<string, DateCellFlag>();
  const unparseableDates = new Set<string>();
  const formulaRiskCells = new Set<string>();
  const emptyRowIndices: number[] = [];

  let trailingWhitespaceCellCount = 0;

  for (let r = 0; r < rowCount; r++) {
    const row = sheet.rows[r];
    let rowNonEmpty = 0;

    for (let c = 0; c < colCount; c++) {
      const raw = row?.[c] ?? '';
      if (raw.length === 0) {
        continue;
      }

      if (hasNonWhitespaceContent(raw)) {
        rowNonEmpty++;
        nonEmptyCounts[c] = (nonEmptyCounts[c] ?? 0) + 1;
      }

      const kinds = detectWhitespaceIssues(raw);
      if (kinds.length > 0) {
        const key = cellKey(r, c);
        whitespaceFlags.set(key, {
          kinds,
          raw,
          trimmed: cleanWhitespace(raw, options.collapseInternalWhitespace),
        });
        whitespaceCounts[c] = (whitespaceCounts[c] ?? 0) + 1;
        rowHasWhitespace[r] = 1;
        if (kinds.includes('trailing')) {
          trailingWhitespaceCellCount++;
        }
      }

      if (isFormulaInjectionRisk(raw)) {
        formulaRiskCells.add(cellKey(r, c));
        formulaRiskCounts[c] = (formulaRiskCounts[c] ?? 0) + 1;
        rowHasFormulaRisk[r] = 1;
      }
    }

    if (rowNonEmpty === 0) {
      rowIsEmpty[r] = 1;
      emptyRowIndices.push(r);
    }
  }

  const columnDateReports: ColumnDateReport[] = [];
  const mixedDateColumnIndices: number[] = [];
  let dateCellsToNormalize = 0;

  for (let c = 0; c < colCount; c++) {
    const dateResult = analyzeDateColumn(
      sheet.rows,
      c,
      sheet.cellMeta,
      options.dateTarget,
      options.dateAmbiguity,
    );
    columnDateReports.push(dateResult.report);

    for (const [key, flag] of dateResult.flags) {
      dateFlags.set(key, flag);
      if (dateResult.report.isMixed && flag.formatted !== cleanWhitespace(flag.raw, false)) {
        dateCellsToNormalize++;
        const rowIndex = rowIndexFromCellKey(key);
        if (rowIndex >= 0 && rowIndex < rowCount) {
          rowHasDateMismatch[rowIndex] = 1;
        }
      }
    }

    for (const key of dateResult.unparseable) {
      unparseableDates.add(key);
      const rowIndex = rowIndexFromCellKey(key);
      if (rowIndex >= 0 && rowIndex < rowCount) {
        rowHasUnparseableDate[rowIndex] = 1;
        rowHasDateMismatch[rowIndex] = 1;
      }
    }

    if (dateResult.report.isMixed) {
      mixedDateColumnIndices.push(c);
    }
  }

  const signatureGroups = new Map<string, number[]>();
  for (let r = 0; r < rowCount; r++) {
    if (rowIsEmpty[r] === 1) {
      continue;
    }
    const row = sheet.rows[r] ?? [];
    const sig = buildRowSignature(
      row,
      colCount,
      options.duplicateTrimBeforeMatch,
      options.duplicateCaseInsensitive,
    );
    const existing = signatureGroups.get(sig);
    if (existing !== undefined) {
      existing.push(r);
    } else {
      signatureGroups.set(sig, [r]);
    }
  }

  const duplicateGroups: DuplicateGroup[] = [];
  const rowDuplicateGroupId = new Int32Array(rowCount);
  const rowDuplicateRemoved = new Uint8Array(rowCount);
  let duplicateRowCount = 0;
  let duplicateRemovedCount = 0;
  let nextGroupId = 1;

  for (const rowIndices of signatureGroups.values()) {
    if (rowIndices.length < 2) {
      continue;
    }
    const keptRowIndex =
      options.duplicateStrategy === 'first' ? rowIndices[0] : rowIndices[rowIndices.length - 1];
    if (keptRowIndex === undefined) {
      continue;
    }

    const groupId = nextGroupId++;
    const removedRowIndices: number[] = [];
    for (const rowIndex of rowIndices) {
      rowDuplicateGroupId[rowIndex] = groupId;
      if (rowIndex !== keptRowIndex) {
        rowDuplicateRemoved[rowIndex] = 1;
        removedRowIndices.push(rowIndex);
      }
    }

    duplicateGroups.push({
      groupId,
      rowIndices,
      keptRowIndex,
      removedRowIndices,
    });
    duplicateRowCount += rowIndices.length;
    duplicateRemovedCount += removedRowIndices.length;
  }

  const columns: ColumnAnalysis[] = [];
  const emptyColumnIndices: number[] = [];

  for (let c = 0; c < colCount; c++) {
    const nonEmptyCount = nonEmptyCounts[c] ?? 0;
    const headerPresent = sheet.headerPresent[c] ?? false;
    const isEmpty = nonEmptyCount === 0;
    const isCompletelyEmpty = isEmpty && !headerPresent;
    const dateReport = columnDateReports[c] ?? {
      colIndex: c,
      isDateColumn: false,
      isMixed: false,
      resolvedOrder: 'none' as const,
      familyCounts: {},
      dominantFamily: null,
      parsedCount: 0,
      unparseableCount: 0,
      ambiguousCount: 0,
    };

    if (isEmpty) {
      emptyColumnIndices.push(c);
    }

    columns.push({
      colIndex: c,
      letter: columnIndexToLetter(c),
      name: sheet.headers[c] ?? `Column ${columnIndexToLetter(c)}`,
      headerPresent,
      isEmpty,
      isCompletelyEmpty,
      nonEmptyCount,
      whitespaceCount: whitespaceCounts[c] ?? 0,
      formulaRiskCount: formulaRiskCounts[c] ?? 0,
      dateReport,
    });
  }

  const rows: RowAnalysis[] = new Array<RowAnalysis>(rowCount);
  for (let r = 0; r < rowCount; r++) {
    const isEmpty = rowIsEmpty[r] === 1;
    const groupIdRaw = rowDuplicateGroupId[r] ?? 0;
    const duplicateGroupId = groupIdRaw > 0 ? groupIdRaw : null;
    const isDuplicate = duplicateGroupId !== null;
    const isDuplicateRemoved = rowDuplicateRemoved[r] === 1;
    const hasWhitespaceIssue = rowHasWhitespace[r] === 1;
    const hasUnparseableDate = rowHasUnparseableDate[r] === 1;
    const hasDateMismatch = rowHasDateMismatch[r] === 1;
    const hasFormulaRisk = rowHasFormulaRisk[r] === 1;

    rows[r] = {
      rowIndex: r,
      isEmpty,
      duplicateGroupId,
      isDuplicate,
      isDuplicateRemoved,
      hasWhitespaceIssue,
      hasDateMismatch,
      hasUnparseableDate,
      hasFormulaRisk,
      hasAnyIssue:
        isEmpty ||
        isDuplicate ||
        hasWhitespaceIssue ||
        hasDateMismatch ||
        hasUnparseableDate ||
        hasFormulaRisk,
    };
  }

  const totalIssueCount =
    duplicateRemovedCount +
    dateCellsToNormalize +
    unparseableDates.size +
    whitespaceFlags.size +
    emptyColumnIndices.length +
    emptyRowIndices.length +
    formulaRiskCells.size;

  const analysisMs = performance.now() - startTime;

  return {
    columns,
    rows,
    duplicateGroups,
    whitespaceFlags,
    dateFlags,
    unparseableDates,
    formulaRiskCells,
    emptyColumnIndices,
    emptyRowIndices,
    mixedDateColumnIndices,
    summary: {
      totalRows: rowCount,
      totalColumns: colCount,
      duplicateGroupCount: duplicateGroups.length,
      duplicateRowCount,
      duplicateRemovedCount,
      mixedDateColumnCount: mixedDateColumnIndices.length,
      dateCellsToNormalize,
      unparseableDateCells: unparseableDates.size,
      whitespaceCellCount: whitespaceFlags.size,
      trailingWhitespaceCellCount,
      emptyColumnCount: emptyColumnIndices.length,
      emptyRowCount: emptyRowIndices.length,
      formulaRiskCellCount: formulaRiskCells.size,
      totalIssueCount,
      analysisMs,
    },
  };
}
