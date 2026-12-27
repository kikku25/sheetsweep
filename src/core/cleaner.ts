import { isFormulaInjectionRisk, neutralizeFormulaCell } from '../security/limits';
import {
  cellKey,
  type CellDiff,
  type CellDiffReason,
  type CleanedResult,
  type CleanOptions,
  type ParsedSheet,
  type SheetAnalysis,
} from './types';
import { cleanWhitespace } from './whitespace';

const MAX_SAMPLE_CHANGES = 40;

export function cleanSheet(
  sheet: ParsedSheet,
  analysis: SheetAnalysis,
  options: CleanOptions,
): CleanedResult {
  const removedColIndices = new Set<number>();
  if (options.dropEmptyColumns) {
    for (const colIndex of analysis.emptyColumnIndices) {
      removedColIndices.add(colIndex);
    }
  }

  const keptColIndices: number[] = [];
  const headers: string[] = [];
  const headerPresent: boolean[] = [];
  for (let c = 0; c < sheet.headers.length; c++) {
    if (removedColIndices.has(c)) {
      continue;
    }
    keptColIndices.push(c);
    headers.push(sheet.headers[c] ?? '');
    headerPresent.push(sheet.headerPresent[c] ?? false);
  }

  const removedRowIndices = new Set<number>();
  let emptyRowsRemoved = 0;
  let duplicatesRemoved = 0;

  if (options.dropEmptyRows) {
    for (const rowIndex of analysis.emptyRowIndices) {
      if (!removedRowIndices.has(rowIndex)) {
        removedRowIndices.add(rowIndex);
        emptyRowsRemoved++;
      }
    }
  }

  if (options.removeDuplicates) {
    for (const group of analysis.duplicateGroups) {
      for (const rowIndex of group.removedRowIndices) {
        if (!removedRowIndices.has(rowIndex)) {
          removedRowIndices.add(rowIndex);
          duplicatesRemoved++;
        }
      }
    }
  }

  const mixedDateColSet = new Set<number>(analysis.mixedDateColumnIndices);
  const keptRowIndices: number[] = [];
  const rows: (readonly string[])[] = [];
  const cellDiffs = new Map<string, CellDiff>();
  const sampleChanges: CellDiff[] = [];

  let cellsTrimmed = 0;
  let datesNormalized = 0;
  let formulasNeutralized = 0;

  for (let r = 0; r < sheet.rows.length; r++) {
    if (removedRowIndices.has(r)) {
      continue;
    }
    keptRowIndices.push(r);

    const sourceRow = sheet.rows[r];
    const outRow = new Array<string>(keptColIndices.length);

    for (let outCol = 0; outCol < keptColIndices.length; outCol++) {
      const c = keptColIndices[outCol];
      if (c === undefined) {
        outRow[outCol] = '';
        continue;
      }

      const before = sourceRow?.[c] ?? '';
      let current = before;
      const reasons: CellDiffReason[] = [];

      if (options.trimWhitespace) {
        const trimmed = cleanWhitespace(current, options.collapseInternalWhitespace);
        if (trimmed !== current) {
          current = trimmed;
          reasons.push('whitespace');
          cellsTrimmed++;
        }
      }

      if (options.normalizeDates && mixedDateColSet.has(c)) {
        const flag = analysis.dateFlags.get(cellKey(r, c));
        if (flag !== undefined && flag.formatted !== current) {
          current = flag.formatted;
          reasons.push('date');
          datesNormalized++;
        }
      }

      if (options.neutralizeFormulas && isFormulaInjectionRisk(current)) {
        const neutralized = neutralizeFormulaCell(current);
        if (neutralized !== current) {
          current = neutralized;
          reasons.push('formula');
          formulasNeutralized++;
        }
      }

      if (reasons.length > 0 && current !== before) {
        const diff: CellDiff = {
          rowIndex: r,
          colIndex: c,
          before,
          after: current,
          reasons,
        };
        cellDiffs.set(cellKey(r, c), diff);
        if (sampleChanges.length < MAX_SAMPLE_CHANGES) {
          sampleChanges.push(diff);
        }
      }

      outRow[outCol] = current;
    }

    rows.push(outRow);
  }

  const emptyColsRemoved = removedColIndices.size;
  const totalChanges = duplicatesRemoved + emptyRowsRemoved + emptyColsRemoved + cellDiffs.size;

  return {
    headers,
    headerPresent,
    rows,
    keptRowIndices,
    keptColIndices,
    removedRowIndices,
    removedColIndices,
    cellDiffs,
    sampleChanges,
    stats: {
      rowsBefore: sheet.rows.length,
      rowsAfter: rows.length,
      colsBefore: sheet.headers.length,
      colsAfter: headers.length,
      duplicatesRemoved,
      emptyRowsRemoved,
      emptyColsRemoved,
      cellsTrimmed,
      datesNormalized,
      formulasNeutralized,
      totalChanges,
    },
    appliedOptions: { ...options },
  };
}
