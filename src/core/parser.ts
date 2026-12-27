import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import {
  MAX_COLUMNS,
  MAX_ROWS,
  detectFileFormat,
  sanitizeBaseName,
  validateFileInput,
} from '../security/limits';
import {
  cellKey,
  type ParsedCellMeta,
  type ParsedSheet,
  type ParsedWorkbook,
  type SourceFileFormat,
} from './types';
import { hasNonWhitespaceContent } from './whitespace';

const MAX_RECORDED_PARSE_WARNINGS = 5;
const MAX_SHEET_NAME_LENGTH = 31;

export function columnIndexToLetter(index: number): string {
  if (!Number.isFinite(index) || index < 0) {
    return '';
  }
  let n = Math.floor(index);
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

function buildEmptySheet(name: string): ParsedSheet {
  return {
    name,
    headers: [],
    headerPresent: [],
    rows: [],
    cellMeta: new Map(),
    detectedDelimiter: null,
    hadBom: false,
    lineEnding: null,
  };
}

function deriveCsvSheetName(fileName: string): string {
  const base = sanitizeBaseName(fileName).slice(0, MAX_SHEET_NAME_LENGTH).trim();
  return base.length > 0 ? base : 'Sheet1';
}

function detectLineEnding(text: string): '\r\n' | '\n' | null {
  const lfIndex = text.indexOf('\n');
  if (lfIndex < 0) {
    return null;
  }
  return lfIndex > 0 && text.charCodeAt(lfIndex - 1) === 13 ? '\r\n' : '\n';
}

function normalizeHeaderRow(
  rawHeaderRow: readonly string[],
  colCount: number,
): { readonly headers: readonly string[]; readonly headerPresent: readonly boolean[] } {
  const headers: string[] = [];
  const headerPresent: boolean[] = [];

  for (let c = 0; c < colCount; c++) {
    const rawHeader = rawHeaderRow[c] ?? '';
    const present = hasNonWhitespaceContent(rawHeader);
    headerPresent.push(present);
    headers.push(present ? rawHeader : `Column ${columnIndexToLetter(c)}`);
  }

  return { headers, headerPresent };
}

function padRowToWidth(row: readonly string[], colCount: number): readonly string[] {
  if (row.length === colCount) {
    return row;
  }
  if (row.length > colCount) {
    return row.slice(0, colCount);
  }
  const padded = new Array<string>(colCount);
  for (let c = 0; c < colCount; c++) {
    padded[c] = row[c] ?? '';
  }
  return padded;
}

const ssfRaw: unknown = XLSX.SSF;

function isDateNumberFormat(z: string | number | undefined): boolean {
  if (typeof z !== 'string' || z.length === 0 || z === 'General') {
    return false;
  }
  if (typeof ssfRaw === 'object' && ssfRaw !== null && 'is_date' in ssfRaw) {
    const fn: unknown = (ssfRaw as { readonly is_date?: unknown }).is_date;
    if (typeof fn === 'function') {
      return Boolean(Reflect.apply(fn, ssfRaw, [z]));
    }
  }
  return false;
}

function extractExcelCell(
  cell: XLSX.CellObject | undefined,
  rowIndex: number,
  colIndex: number,
  cellMeta: Map<string, ParsedCellMeta>,
): string {
  if (cell === undefined) {
    return '';
  }

  switch (cell.t) {
    case 's':
      return typeof cell.v === 'string' ? cell.v : (cell.w ?? '');
    case 'n': {
      if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
        if (isDateNumberFormat(cell.z)) {
          cellMeta.set(cellKey(rowIndex, colIndex), {
            excelSerial: cell.v,
            isDateSerial: true,
            numericValue: cell.v,
          });
        } else {
          cellMeta.set(cellKey(rowIndex, colIndex), {
            numericValue: cell.v,
          });
        }
        return cell.w ?? String(cell.v);
      }
      return cell.w ?? '';
    }
    case 'b':
      return cell.w ?? (cell.v === true ? 'TRUE' : 'FALSE');
    case 'd':
      return cell.w ?? (cell.v instanceof Date ? cell.v.toISOString().slice(0, 10) : '');
    case 'e':
      return cell.w ?? '';
    case 'z':
      return '';
  }
}

export function parseCsvText(
  text: string,
  fileName: string,
  fileSizeBytes = text.length,
  format?: 'csv' | 'tsv',
): ParsedWorkbook {
  const resolvedFormat: 'csv' | 'tsv' =
    format ?? (detectFileFormat(fileName) === 'tsv' ? 'tsv' : 'csv');
  const hadBom = text.charCodeAt(0) === 0xfeff;
  const withoutBom = hadBom ? text.slice(1) : text;
  const lineEnding = detectLineEnding(withoutBom);
  const sheetName = deriveCsvSheetName(fileName);

  if (withoutBom.length === 0) {
    return {
      fileName,
      fileSizeBytes,
      format: resolvedFormat,
      sheets: [buildEmptySheet(sheetName)],
      activeSheetIndex: 0,
      truncated: false,
      warnings: ['The file contains no data.'],
    };
  }

  const parsed = Papa.parse<string[]>(withoutBom, {
    header: false,
    skipEmptyLines: false,
    delimiter: resolvedFormat === 'tsv' ? '\t' : '',
  });

  const rawRows = parsed.data;
  if (withoutBom.endsWith('\n') || withoutBom.endsWith('\r')) {
    const lastRow = rawRows[rawRows.length - 1];
    if (lastRow !== undefined && lastRow.length === 1 && lastRow[0] === '') {
      rawRows.pop();
    }
  }

  const warnings: string[] = [];
  let truncated = false;

  if (rawRows.length === 0) {
    return {
      fileName,
      fileSizeBytes,
      format: resolvedFormat,
      sheets: [buildEmptySheet(sheetName)],
      activeSheetIndex: 0,
      truncated: false,
      warnings: ['The file contains no data.'],
    };
  }

  const rawHeaderRow = rawRows[0] ?? [];
  const totalDataRows = rawRows.length - 1;
  const keptDataRowCount = Math.min(totalDataRows, MAX_ROWS);
  if (totalDataRows > MAX_ROWS) {
    truncated = true;
    warnings.push(
      `Row limit reached: loaded the first ${MAX_ROWS.toLocaleString()} of ${totalDataRows.toLocaleString()} data rows.`,
    );
  }

  let maxCols = rawHeaderRow.length;
  for (let i = 1; i <= keptDataRowCount; i++) {
    const rowLen = rawRows[i]?.length ?? 0;
    if (rowLen > maxCols) {
      maxCols = rowLen;
    }
  }

  if (maxCols > MAX_COLUMNS) {
    truncated = true;
    warnings.push(
      `Column limit reached: loaded the first ${MAX_COLUMNS} of ${maxCols} columns.`,
    );
    maxCols = MAX_COLUMNS;
  }

  const { headers, headerPresent } = normalizeHeaderRow(rawHeaderRow, maxCols);
  const rows: (readonly string[])[] = [];
  for (let i = 1; i <= keptDataRowCount; i++) {
    rows.push(padRowToWidth(rawRows[i] ?? [], maxCols));
  }

  let parseErrorCount = 0;
  for (const err of parsed.errors) {
    if (err.code === 'UndetectableDelimiter' && maxCols <= 1) {
      continue;
    }
    parseErrorCount++;
    if (warnings.length < MAX_RECORDED_PARSE_WARNINGS) {
      const lineLabel = err.row !== undefined ? ` (row ${err.row + 1})` : '';
      warnings.push(`CSV parse warning${lineLabel}: ${err.message}`);
    }
  }
  if (parseErrorCount > MAX_RECORDED_PARSE_WARNINGS) {
    warnings.push(`Additional parse warnings omitted (${parseErrorCount} total).`);
  }

  const sheet: ParsedSheet = {
    name: sheetName,
    headers,
    headerPresent,
    rows,
    cellMeta: new Map(),
    detectedDelimiter: parsed.meta.delimiter || (resolvedFormat === 'tsv' ? '\t' : ','),
    hadBom,
    lineEnding,
  };

  return {
    fileName,
    fileSizeBytes,
    format: resolvedFormat,
    sheets: [sheet],
    activeSheetIndex: 0,
    truncated,
    warnings,
  };
}

export function parseWorkbookBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  fileSizeBytes = buffer.byteLength,
  format?: SourceFileFormat,
): ParsedWorkbook {
  const resolvedFormat: SourceFileFormat = format ?? detectFileFormat(fileName) ?? 'xlsx';
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: false,
    cellNF: true,
    cellText: true,
  });

  const warnings: string[] = [];
  let truncated = false;
  const sheets: ParsedSheet[] = [];

  if (workbook.SheetNames.length === 0) {
    warnings.push('Workbook contains no worksheets.');
    return {
      fileName,
      fileSizeBytes,
      format: resolvedFormat,
      sheets: [buildEmptySheet('Sheet1')],
      activeSheetIndex: 0,
      truncated: false,
      warnings,
    };
  }

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    const ref = ws?.['!ref'];
    if (ws === undefined || ref === undefined) {
      sheets.push(buildEmptySheet(sheetName));
      continue;
    }

    const range = XLSX.utils.decode_range(ref);
    const totalCols = range.e.c - range.s.c + 1;
    const totalDataRows = Math.max(0, range.e.r - range.s.r);

    let colCount = totalCols;
    if (colCount > MAX_COLUMNS) {
      truncated = true;
      warnings.push(
        `Sheet "${sheetName}" column limit reached: loaded ${MAX_COLUMNS} of ${colCount} columns.`,
      );
      colCount = MAX_COLUMNS;
    }

    let dataRowCount = totalDataRows;
    if (dataRowCount > MAX_ROWS) {
      truncated = true;
      warnings.push(
        `Sheet "${sheetName}" row limit reached: loaded ${MAX_ROWS.toLocaleString()} of ${dataRowCount.toLocaleString()} data rows.`,
      );
      dataRowCount = MAX_ROWS;
    }

    const cellMeta = new Map<string, ParsedCellMeta>();
    const rawHeaders: string[] = new Array<string>(colCount);
    for (let c = 0; c < colCount; c++) {
      const addr = XLSX.utils.encode_cell({ r: range.s.r, c: range.s.c + c });
      const cell = ws[addr] as XLSX.CellObject | undefined;
      rawHeaders[c] =
        cell === undefined
          ? ''
          : cell.t === 's' && typeof cell.v === 'string'
            ? cell.v
            : (cell.w ?? (cell.v !== undefined ? String(cell.v) : ''));
    }

    const { headers, headerPresent } = normalizeHeaderRow(rawHeaders, colCount);
    const rows: (readonly string[])[] = new Array<readonly string[]>(dataRowCount);

    for (let r = 0; r < dataRowCount; r++) {
      const sourceRow = range.s.r + 1 + r;
      const row = new Array<string>(colCount);
      for (let c = 0; c < colCount; c++) {
        const addr = XLSX.utils.encode_cell({ r: sourceRow, c: range.s.c + c });
        const cell = ws[addr] as XLSX.CellObject | undefined;
        row[c] = extractExcelCell(cell, r, c, cellMeta);
      }
      rows[r] = row;
    }

    sheets.push({
      name: sheetName,
      headers,
      headerPresent,
      rows,
      cellMeta,
      detectedDelimiter: null,
      hadBom: false,
      lineEnding: null,
    });
  }

  return {
    fileName,
    fileSizeBytes,
    format: resolvedFormat,
    sheets,
    activeSheetIndex: 0,
    truncated,
    warnings,
  };
}

export async function parseFile(file: File): Promise<ParsedWorkbook> {
  const validation = validateFileInput(file.name, file.size);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const workbook =
    validation.format === 'csv' || validation.format === 'tsv'
      ? parseCsvText(await file.text(), file.name, file.size, validation.format)
      : parseWorkbookBuffer(await file.arrayBuffer(), file.name, file.size, validation.format);

  if (validation.warning === null) {
    return workbook;
  }

  return {
    ...workbook,
    warnings: [validation.warning, ...workbook.warnings],
  };
}
