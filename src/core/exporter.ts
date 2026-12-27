import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { isFormulaInjectionRisk } from '../security/limits';
import { type CleanedResult, type ExportOptions, type SheetAnalysis } from './types';

const INVALID_SHEET_NAME_CHARS_RE = /[[\]:*?/\\]/g;
const MAX_SHEET_NAME_LENGTH = 31;
const MIN_COL_WIDTH = 10;
const MAX_COL_WIDTH = 48;
const WIDTH_SAMPLE_ROW_LIMIT = 2_000;

export function sanitizeSheetName(name: string): string {
  const cleaned = name
    .replace(INVALID_SHEET_NAME_CHARS_RE, '')
    .trim()
    .replace(/^'+|'+$/g, '')
    .slice(0, MAX_SHEET_NAME_LENGTH)
    .trim();

  return cleaned.length > 0 ? cleaned : 'Cleaned';
}

export function serializeCleanedToCsv(result: CleanedResult, options: ExportOptions): string {
  if (result.headers.length === 0 && result.rows.length === 0) {
    return options.format === 'csv' && options.includeBom ? '\uFEFF' : '';
  }

  const delimiter = options.format === 'tsv' ? '\t' : ',';
  const data: string[][] = [[...result.headers], ...result.rows.map((row) => [...row])];
  const serialized = Papa.unparse(data, {
    delimiter,
    newline: options.lineEnding,
  });

  return options.format === 'csv' && options.includeBom ? `\uFEFF${serialized}` : serialized;
}

export function serializeCleanedToXlsx(result: CleanedResult, sheetName?: string): Uint8Array {
  const data: string[][] =
    result.headers.length > 0 || result.rows.length > 0
      ? [[...result.headers], ...result.rows.map((row) => [...row])]
      : [[]];

  const ws = XLSX.utils.aoa_to_sheet(data);
  const totalRows = data.length;
  const colCount = result.headers.length;

  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < colCount; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr] as XLSX.CellObject | undefined;
      if (cell === undefined) {
        continue;
      }
      const value = data[r]?.[c] ?? '';
      if (value === '') {
        delete ws[addr];
        continue;
      }
      // Force string cell type and drop any formula metadata so spreadsheet values stay literal text.
      cell.t = 's';
      cell.v = value;
      delete cell.f;
      if (result.appliedOptions.neutralizeFormulas || isFormulaInjectionRisk(value)) {
        cell.z = '@';
      }
    }
  }

  const sampleRowLimit = Math.min(result.rows.length, WIDTH_SAMPLE_ROW_LIMIT);
  const cols: XLSX.ColInfo[] = [];
  for (let c = 0; c < colCount; c++) {
    let maxLen = (result.headers[c] ?? '').length;
    for (let r = 0; r < sampleRowLimit; r++) {
      const len = (result.rows[r]?.[c] ?? '').length;
      if (len > maxLen) {
        maxLen = len;
      }
    }
    cols.push({ wch: Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTH, maxLen + 2)) });
  }
  if (cols.length > 0) {
    ws['!cols'] = cols;
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(sheetName ?? 'Cleaned'));
  // Enable DEFLATE zip compression so exported .xlsx files match Excel's native file size.
  const output = XLSX.write(wb, {
    type: 'array',
    bookType: 'xlsx',
    compression: true,
  }) as ArrayBuffer;
  return new Uint8Array(output);
}

export function buildExportBlob(
  result: CleanedResult,
  options: ExportOptions,
  sheetName?: string,
): Blob {
  if (options.format === 'xlsx') {
    const bytes = serializeCleanedToXlsx(result, sheetName);
    return new Blob([bytes.slice()], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }

  const text = serializeCleanedToCsv(result, options);
  const mime =
    options.format === 'tsv'
      ? 'text/tab-separated-values;charset=utf-8'
      : 'text/csv;charset=utf-8';
  return new Blob([text], { type: mime });
}

export function buildReportJson(
  fileName: string,
  sheetName: string,
  analysis: SheetAnalysis,
  result: CleanedResult,
): string {
  const report = {
    tool: 'SheetSweep',
    generatedAt: new Date().toISOString(),
    sourceFile: fileName,
    sheetName,
    appliedOptions: result.appliedOptions,
    summary: analysis.summary,
    cleaningStats: result.stats,
    duplicateGroups: analysis.duplicateGroups,
    mixedDateColumns: analysis.mixedDateColumnIndices.map((colIndex) => {
      const col = analysis.columns[colIndex];
      return {
        colIndex,
        letter: col?.letter ?? '',
        name: col?.name ?? '',
        dateReport: col?.dateReport ?? null,
      };
    }),
    emptyColumns: analysis.emptyColumnIndices.map((colIndex) => {
      const col = analysis.columns[colIndex];
      return {
        colIndex,
        letter: col?.letter ?? '',
        name: col?.name ?? '',
        headerPresent: col?.headerPresent ?? false,
      };
    }),
    emptyRows: analysis.emptyRowIndices,
    sampleChanges: result.sampleChanges,
  };

  return JSON.stringify(report, null, 2);
}
