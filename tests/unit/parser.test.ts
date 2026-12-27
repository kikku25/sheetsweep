import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { MAX_COLUMNS, MAX_ROWS } from '../../src/security/limits';
import {
  columnIndexToLetter,
  parseCsvText,
  parseFile,
  parseWorkbookBuffer,
} from '../../src/core/parser';
import { cellKey } from '../../src/core/types';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

describe('columnIndexToLetter', () => {
  it('converts zero-based indices to Excel letters', () => {
    expect(columnIndexToLetter(0)).toBe('A');
    expect(columnIndexToLetter(25)).toBe('Z');
    expect(columnIndexToLetter(26)).toBe('AA');
    expect(columnIndexToLetter(51)).toBe('AZ');
    expect(columnIndexToLetter(52)).toBe('BA');
    expect(columnIndexToLetter(701)).toBe('ZZ');
    expect(columnIndexToLetter(702)).toBe('AAA');
    expect(columnIndexToLetter(-1)).toBe('');
    expect(columnIndexToLetter(Number.NaN)).toBe('');
  });
});

describe('parseCsvText', () => {
  it('strips UTF-8 BOM, detects CRLF/LF, and parses quoted fields', () => {
    const csv = '\uFEFFName,,Note\r\n"Rostova, Elena",1,"Line 1\nLine 2"\r\nBob,2,ok\r\n';
    const wb = parseCsvText(csv, 'orders.csv');
    const sheet = wb.sheets[0]!;
    expect(wb.format).toBe('csv');
    expect(sheet.hadBom).toBe(true);
    expect(sheet.lineEnding).toBe('\r\n');
    expect(sheet.detectedDelimiter).toBe(',');
    expect(sheet.headers).toEqual(['Name', 'Column B', 'Note']);
    expect(sheet.headerPresent).toEqual([true, false, true]);
    expect(sheet.rows).toEqual([
      ['Rostova, Elena', '1', 'Line 1\nLine 2'],
      ['Bob', '2', 'ok'],
    ]);

    const lf = parseCsvText('A,B\n1,2', 'lf.csv');
    expect(lf.sheets[0]?.hadBom).toBe(false);
    expect(lf.sheets[0]?.lineEnding).toBe('\n');

    const single = parseCsvText('HeaderOnly', 'single.csv');
    expect(single.sheets[0]?.lineEnding).toBeNull();
    expect(single.warnings).toEqual([]);
  });

  it('pads ragged rows and preserves intentional blank rows while dropping EOF newline', () => {
    const csv = 'A,B\n1\n,\n2,3,4\n';
    const wb = parseCsvText(csv, 'ragged.csv');
    const sheet = wb.sheets[0]!;
    expect(sheet.headers).toEqual(['A', 'B', 'Column C']);
    expect(sheet.rows).toEqual([
      ['1', '', ''],
      ['', '', ''],
      ['2', '3', '4'],
    ]);

    const intentionalBlank = parseCsvText('A,B\r\n1,2\r\n\r\n3,4\r\n', 'blank.csv');
    expect(intentionalBlank.sheets[0]?.rows).toEqual([
      ['1', '2'],
      ['', ''],
      ['3', '4'],
    ]);
  });

  it('warns on empty or BOM-only CSV input', () => {
    const empty = parseCsvText('', 'empty.csv');
    expect(empty.sheets[0]?.rows).toEqual([]);
    expect(empty.warnings).toEqual(['The file contains no data.']);

    const bomOnly = parseCsvText('\uFEFF', 'bom.csv');
    expect(bomOnly.sheets[0]?.rows).toEqual([]);
    expect(bomOnly.warnings).toEqual(['The file contains no data.']);
  });

  it('detects TSV delimiter automatically from filename', () => {
    const wb = parseCsvText('ID\tName\n1\t  Alice  \n', 'data.tsv');
    expect(wb.format).toBe('tsv');
    expect(wb.sheets[0]?.detectedDelimiter).toBe('\t');
    expect(wb.sheets[0]?.rows).toEqual([['1', '  Alice  ']]);
  });

  it('records capped parse warnings for malformed CSV quotes', () => {
    const bad = [
      'A,B',
      '"unclosed1,b',
      '"unclosed2,b',
      '"unclosed3,b',
      '"unclosed4,b',
      '"unclosed5,b',
      '"unclosed6,b',
      '"unclosed7,b',
    ].join('\n');
    const wb = parseCsvText(bad, 'broken.csv');
    expect(wb.warnings.length).toBeGreaterThan(0);
    expect(wb.warnings.some((w) => w.includes('CSV parse warning'))).toBe(true);
  });

  it('truncates rows beyond MAX_ROWS and columns beyond MAX_COLUMNS with warnings', () => {
    const manyRows = `H\n${'x\n'.repeat(MAX_ROWS + 2)}`;
    const rowWb = parseCsvText(manyRows, 'many-rows.csv');
    expect(rowWb.truncated).toBe(true);
    expect(rowWb.sheets[0]?.rows).toHaveLength(MAX_ROWS);
    expect(rowWb.warnings.some((w) => w.includes('Row limit reached'))).toBe(true);

    const headers = Array.from({ length: MAX_COLUMNS + 2 }, (_, i) => `C${i}`).join(',');
    const vals = Array.from({ length: MAX_COLUMNS + 2 }, (_, i) => String(i)).join(',');
    const colWb = parseCsvText(`${headers}\n${vals}`, 'many-cols.csv');
    expect(colWb.truncated).toBe(true);
    expect(colWb.sheets[0]?.headers).toHaveLength(MAX_COLUMNS);
    expect(colWb.warnings.some((w) => w.includes('Column limit reached'))).toBe(true);
  });
});

describe('parseWorkbookBuffer', () => {
  it('parses multi-sheet XLSX with dates, whitespace, formulas, and empty sheet', () => {
    const wb = XLSX.utils.book_new();
    const ws1: XLSX.WorkSheet = {
      A1: { t: 's', v: 'Name' },
      B1: { t: 's', v: 'Date' },
      C1: { t: 's', v: 'Amount' },
      D1: { t: 's', v: 'Flag' },
      E1: { t: 's', v: 'Calc' },
      F1: { t: 's', v: 'Err' },
      A2: { t: 's', v: '  Alice  ' },
      B2: { t: 'n', v: 46023, z: 'yyyy-mm-dd', w: '2026-01-01' },
      C2: { t: 'n', v: 125.5 },
      D2: { t: 'b', v: true },
      E2: { t: 'n', f: '1+1', v: 2, w: '2' },
      F2: { t: 'e', v: 0x07, w: '#DIV/0!' },
      '!ref': 'A1:F2',
    };
    const ws2 = XLSX.utils.aoa_to_sheet([]);

    XLSX.utils.book_append_sheet(wb, ws1, 'Orders');
    XLSX.utils.book_append_sheet(wb, ws2, 'Blank');

    const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsed = parseWorkbookBuffer(raw, 'multi.xlsx');

    expect(parsed.format).toBe('xlsx');
    expect(parsed.sheets).toHaveLength(2);
    expect(parsed.sheets[0]?.name).toBe('Orders');
    expect(parsed.sheets[0]?.rows[0]).toEqual([
      '  Alice  ',
      '2026-01-01',
      '125.5',
      'TRUE',
      '2',
      '#DIV/0!',
    ]);
    const dateMeta = parsed.sheets[0]?.cellMeta.get(cellKey(0, 1));
    expect(dateMeta?.isDateSerial).toBe(true);
    expect(dateMeta?.excelSerial).toBe(46023);
    const numMeta = parsed.sheets[0]?.cellMeta.get(cellKey(0, 2));
    expect(numMeta?.isDateSerial).toBeUndefined();
    expect(numMeta?.numericValue).toBe(125.5);

    expect(parsed.sheets[1]?.name).toBe('Blank');
    expect(parsed.sheets[1]?.headers).toEqual([]);
    expect(parsed.sheets[1]?.rows).toEqual([]);
  });
});

describe('parseFile', () => {
  it('parses CSV and XLSX File objects and rejects unsupported files', async () => {
    const csvFile = new File(['A,B\n1,2\n'], 'sample.csv', { type: 'text/csv' });
    const csvWb = await parseFile(csvFile);
    expect(csvWb.format).toBe('csv');
    expect(csvWb.sheets[0]?.rows).toEqual([['1', '2']]);

    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['X'], ['y']]), 'Sheet1');
    const bytes = new Uint8Array(
      XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
    );
    const xlsxFile = new File([toArrayBuffer(bytes)], 'sample.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const xlsxWb = await parseFile(xlsxFile);
    expect(xlsxWb.format).toBe('xlsx');
    expect(xlsxWb.sheets[0]?.rows).toEqual([['y']]);

    const badFile = new File(['oops'], 'bad.zip', { type: 'application/zip' });
    await expect(parseFile(badFile)).rejects.toThrow('Unsupported file format');
  });

  it('prepends large-file warning when size exceeds warning threshold', async () => {
    const bigFile = new File(['A,B\n1,2\n'], 'big.csv', { type: 'text/csv' });
    Object.defineProperty(bigFile, 'size', { value: 16 * 1024 * 1024 });
    const wb = await parseFile(bigFile);
    expect(wb.warnings[0]).toContain('Large file');
  });
});
