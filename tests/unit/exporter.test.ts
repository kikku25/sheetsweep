import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { analyzeSheet } from '../../src/core/analyzer';
import { cleanSheet } from '../../src/core/cleaner';
import {
  buildExportBlob,
  buildReportJson,
  sanitizeSheetName,
  serializeCleanedToCsv,
  serializeCleanedToXlsx,
} from '../../src/core/exporter';
import { buildSampleWorkbook } from '../../src/core/sample';
import {
  type CleanedResult,
  DEFAULT_CLEAN_OPTIONS,
  DEFAULT_EXPORT_OPTIONS,
  type ParsedSheet,
} from '../../src/core/types';

function makeCleaned(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  neutralizeFormulas = false,
): CleanedResult {
  const sheet: ParsedSheet = {
    name: 'Orders',
    headers,
    headerPresent: headers.map((h) => h.length > 0),
    rows,
    cellMeta: new Map(),
    detectedDelimiter: ',',
    hadBom: false,
    lineEnding: '\n',
  };
  const opts = { ...DEFAULT_CLEAN_OPTIONS, neutralizeFormulas };
  return cleanSheet(sheet, analyzeSheet(sheet, opts), opts);
}

describe('sanitizeSheetName', () => {
  it('removes forbidden chars, trims apostrophes, truncates to 31 chars, and falls back', () => {
    expect(sanitizeSheetName("'[Q4]: Sales*?/\\Report'")).toBe('Q4 SalesReport');
    expect(sanitizeSheetName('A'.repeat(45))).toHaveLength(31);
    expect(sanitizeSheetName('   ')).toBe('Cleaned');
    expect(sanitizeSheetName('[]:*?/\\')).toBe('Cleaned');
  });
});

describe('serializeCleanedToCsv', () => {
  it('serializes CSV with/without BOM and CRLF/LF line endings', () => {
    const cleaned = makeCleaned(['Name', 'Note'], [['Alice', 'a, b']]);

    const withBom = serializeCleanedToCsv(cleaned, {
      format: 'csv',
      includeBom: true,
      lineEnding: '\r\n',
    });
    expect(withBom.startsWith('\uFEFF')).toBe(true);
    expect(withBom).toBe('\uFEFFName,Note\r\nAlice,"a, b"');

    const noBomLf = serializeCleanedToCsv(cleaned, {
      format: 'csv',
      includeBom: false,
      lineEnding: '\n',
    });
    expect(noBomLf).toBe('Name,Note\nAlice,"a, b"');
  });

  it('serializes TSV using tab delimiter and no BOM', () => {
    const cleaned = makeCleaned(['A', 'B'], [['1', '2']]);
    const tsv = serializeCleanedToCsv(cleaned, {
      format: 'tsv',
      includeBom: true,
      lineEnding: '\n',
    });
    expect(tsv.startsWith('\uFEFF')).toBe(false);
    expect(tsv).toBe('A\tB\n1\t2');
  });

  it('handles empty cleaned results cleanly', () => {
    const empty = makeCleaned([], []);
    expect(
      serializeCleanedToCsv(empty, { format: 'csv', includeBom: true, lineEnding: '\n' }),
    ).toBe('\uFEFF');
    expect(
      serializeCleanedToCsv(empty, { format: 'csv', includeBom: false, lineEnding: '\n' }),
    ).toBe('');
  });
});

describe('serializeCleanedToXlsx', () => {
  it('round-trips through XLSX.read keeping formula cells as plain text strings', () => {
    const cleaned = makeCleaned(['ID', 'Payload'], [['1', '=SUM(A1:A2)']], false);
    const bytes = serializeCleanedToXlsx(cleaned, 'Very:Long/Invalid*SheetNameOver31Chars');

    const wb = XLSX.read(bytes, { type: 'array', cellNF: true });
    const sheetName = wb.SheetNames[0]!;
    expect(sheetName.length).toBeLessThanOrEqual(31);
    expect(sheetName).not.toMatch(/[[\]:*?/\\]/);

    const ws = wb.Sheets[sheetName]!;
    const payloadCell = ws['B2'] as XLSX.CellObject;
    expect(payloadCell.t).toBe('s');
    expect(payloadCell.v).toBe('=SUM(A1:A2)');
    expect(payloadCell.f).toBeUndefined();
    expect(payloadCell.z).toBe('@');
  });

  it('handles empty cleaned sheets without crashing', () => {
    const empty = makeCleaned([], []);
    const bytes = serializeCleanedToXlsx(empty, 'Empty');
    const wb = XLSX.read(bytes, { type: 'array', cellNF: true });
    expect(wb.SheetNames).toEqual(['Empty']);
  });

  it('writes DEFLATE-compressed XLSX and omits blank cells to keep output compact', () => {
    const rows = Array.from({ length: 400 }, (_, i) => [
      `ORD-${1000 + i}`,
      `Customer ${i % 25}`,
      '2026-10-14',
      i % 2 === 0 ? 'Paid' : 'Pending',
      '',
    ]);
    const cleaned = makeCleaned(['ID', 'Customer', 'Date', 'Status', 'Notes'], rows);
    const bytes = serializeCleanedToXlsx(cleaned, 'Orders');

    // Compare against an uncompressed workbook built from the same sheet data.
    const rawWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      rawWb,
      XLSX.utils.aoa_to_sheet([
        ['ID', 'Customer', 'Date', 'Status', 'Notes'],
        ...rows.map((r) => [...r]),
      ]),
      'Orders',
    );
    const uncompressed = new Uint8Array(
      XLSX.write(rawWb, { type: 'array', bookType: 'xlsx', compression: false }) as ArrayBuffer,
    );

    expect(bytes.byteLength).toBeLessThan(uncompressed.byteLength / 2);

    const parsed = XLSX.read(bytes, { type: 'array' });
    const ws = parsed.Sheets['Orders']!;
    expect(ws['E2']).toBeUndefined();
    expect((ws['A2'] as XLSX.CellObject).v).toBe('ORD-1000');
  });
});

describe('buildExportBlob', () => {
  it('returns blobs with accurate MIME types for CSV, TSV, and XLSX', async () => {
    const cleaned = makeCleaned(['Col'], [['Val']]);

    const csvBlob = buildExportBlob(cleaned, DEFAULT_EXPORT_OPTIONS, 'Sheet1');
    expect(csvBlob.type).toBe('text/csv;charset=utf-8');
    expect(await csvBlob.text()).toContain('Col');

    const tsvBlob = buildExportBlob(
      cleaned,
      { format: 'tsv', includeBom: false, lineEnding: '\n' },
      'Sheet1',
    );
    expect(tsvBlob.type).toBe('text/tab-separated-values;charset=utf-8');

    const xlsxBlob = buildExportBlob(
      cleaned,
      { format: 'xlsx', includeBom: false, lineEnding: '\r\n' },
      'Sheet1',
    );
    expect(xlsxBlob.type).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(xlsxBlob.size).toBeGreaterThan(0);
  });
});

describe('buildReportJson', () => {
  it('produces valid JSON report with accurate counts and metadata', () => {
    const wb = buildSampleWorkbook();
    const sheet = wb.sheets[0]!;
    const analysis = analyzeSheet(sheet, DEFAULT_CLEAN_OPTIONS);
    const cleaned = cleanSheet(sheet, analysis, DEFAULT_CLEAN_OPTIONS);

    const raw = buildReportJson(wb.fileName, sheet.name, analysis, cleaned);
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    expect(parsed.tool).toBe('SheetSweep');
    expect(typeof parsed.generatedAt).toBe('string');
    expect(parsed.sourceFile).toBe(wb.fileName);
    expect(parsed.sheetName).toBe(sheet.name);
    expect(parsed.summary).toEqual(analysis.summary);
    expect(parsed.cleaningStats).toEqual(cleaned.stats);
    expect(parsed.duplicateGroups).toHaveLength(3);
    expect(parsed.mixedDateColumns).toHaveLength(1);
    expect(parsed.emptyColumns).toHaveLength(2);
    expect(parsed.emptyRows).toHaveLength(2);
  });
});
