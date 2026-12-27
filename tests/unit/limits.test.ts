import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_SIZE_BYTES,
  SUPPORTED_EXTENSIONS,
  WARN_FILE_SIZE_BYTES,
  buildCleanedFileName,
  detectFileFormat,
  formatBytes,
  isFormulaInjectionRisk,
  neutralizeFormulaCell,
  sanitizeBaseName,
  validateFileInput,
} from '../../src/security/limits';

describe('detectFileFormat', () => {
  it('recognizes all supported extensions case-insensitively', () => {
    expect(detectFileFormat('report.csv')).toBe('csv');
    expect(detectFileFormat('REPORT.CSV')).toBe('csv');
    expect(detectFileFormat('data.tsv')).toBe('tsv');
    expect(detectFileFormat('data.TSV')).toBe('tsv');
    expect(detectFileFormat('export.txt')).toBe('csv');
    expect(detectFileFormat('export.TXT')).toBe('csv');
    expect(detectFileFormat('book.xlsx')).toBe('xlsx');
    expect(detectFileFormat('book.XlSx')).toBe('xlsx');
    expect(detectFileFormat('legacy.xls')).toBe('xls');
    expect(detectFileFormat('macro.xlsm')).toBe('xlsm');
    expect(detectFileFormat('open.ods')).toBe('ods');
    expect(detectFileFormat('open.ODS')).toBe('ods');
    expect(SUPPORTED_EXTENSIONS).toHaveLength(7);
  });

  it('handles directory paths and dotfiles safely', () => {
    expect(detectFileFormat('C:\\folder\\sub\\sales.xlsx')).toBe('xlsx');
    expect(detectFileFormat('/var/data/users.tsv')).toBe('tsv');
    expect(detectFileFormat('.csv')).toBe('csv');
    expect(detectFileFormat('folder.with.dots/noext')).toBeNull();
  });

  it('rejects unknown or missing extensions', () => {
    expect(detectFileFormat('archive.zip')).toBeNull();
    expect(detectFileFormat('script.exe')).toBeNull();
    expect(detectFileFormat('notes.pdf')).toBeNull();
    expect(detectFileFormat('README')).toBeNull();
    expect(detectFileFormat('')).toBeNull();
  });
});

describe('validateFileInput', () => {
  it('rejects unsupported file formats', () => {
    const res = validateFileInput('malware.exe', 1024);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('Unsupported file format');
    }
  });

  it('rejects 0-byte, negative, NaN, and Infinity sizes', () => {
    for (const badSize of [0, -1, -1000, Number.NaN, Number.POSITIVE_INFINITY]) {
      const res = validateFileInput('data.csv', badSize);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain('empty');
      }
    }
  });

  it('accepts normal files without warnings up to WARN_FILE_SIZE_BYTES', () => {
    const small = validateFileInput('data.csv', 1024);
    expect(small).toEqual({ ok: true, format: 'csv', warning: null });

    const exactWarn = validateFileInput('big.xlsx', WARN_FILE_SIZE_BYTES);
    expect(exactWarn).toEqual({ ok: true, format: 'xlsx', warning: null });
  });

  it('warns above 15 MB and rejects above 50 MB', () => {
    const warn = validateFileInput('large.csv', WARN_FILE_SIZE_BYTES + 1);
    expect(warn.ok).toBe(true);
    if (warn.ok) {
      expect(warn.format).toBe('csv');
      expect(warn.warning).toContain('Large file');
    }

    const exactMax = validateFileInput('huge.xlsx', MAX_FILE_SIZE_BYTES);
    expect(exactMax.ok).toBe(true);
    if (exactMax.ok) {
      expect(exactMax.warning).toContain('Large file');
    }

    const tooBig = validateFileInput('too-big.csv', MAX_FILE_SIZE_BYTES + 1);
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) {
      expect(tooBig.error).toContain('exceeds');
    }
  });
});

describe('isFormulaInjectionRisk', () => {
  it('flags spreadsheet formula injection payloads', () => {
    const risky = [
      '=SUM(A1)',
      '=1+1',
      "+cmd|' /C calc'!A0",
      '-2+3',
      '@SUM(1)',
      '\t=cmd',
      '\r=cmd',
      '\tplain',
      '\rplain',
      '  =HYPERLINK("https://example.com","click")',
      '+A1',
      '-SUM(B1:B4)',
    ];
    for (const payload of risky) {
      expect(
        isFormulaInjectionRisk(payload),
        `expected risky: ${JSON.stringify(payload)}`,
      ).toBe(true);
    }
  });

  it('allows plain signed numbers, quoted text, blank cells, and normal text', () => {
    const safe = [
      '-42.50',
      '+123',
      '1,250.00',
      '+1,250.00',
      '-1,250,000.50',
      '-12.5%',
      '+5%',
      '1e-5',
      '-1.2e-4',
      '+3E+2',
      '+.5',
      '-.25%',
      "'=already-quoted",
      "'+cmd",
      'Normal text',
      'Hello = world',
      '',
      '   ',
      '\t  ',
    ];
    for (const value of safe) {
      expect(isFormulaInjectionRisk(value), `expected safe: ${JSON.stringify(value)}`).toBe(
        false,
      );
    }
  });
});

describe('neutralizeFormulaCell', () => {
  it('prefixes risky cells with an apostrophe without double-quoting', () => {
    expect(neutralizeFormulaCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(neutralizeFormulaCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(neutralizeFormulaCell('\t=cmd')).toBe("'\t=cmd");
    expect(neutralizeFormulaCell("'=already-quoted")).toBe("'=already-quoted");
    expect(neutralizeFormulaCell('-42.50')).toBe('-42.50');
    expect(neutralizeFormulaCell('Plain text')).toBe('Plain text');
  });
});

describe('sanitizeBaseName', () => {
  it('strips paths, extensions, reserved Windows chars, control chars, and trailing dots', () => {
    expect(sanitizeBaseName('C:\\Users\\test\\Q4:Sales?.xlsx')).toBe('Q4Sales');
    expect(sanitizeBaseName('/tmp/dir/report<2026>|v1*.csv')).toBe('report2026v1');
    expect(sanitizeBaseName('file\u0000\u001fname\u007f.csv')).toBe('filename');
    expect(sanitizeBaseName('trailing... .csv')).toBe('trailing');
    expect(sanitizeBaseName('multiple   spaces name.tsv')).toBe('multiple spaces name');
    expect(sanitizeBaseName('tab\tstripped.tsv')).toBe('tabstripped');
    expect(sanitizeBaseName('noextension')).toBe('noextension');
  });

  it('truncates long names to 100 chars and trims trailing dots/spaces', () => {
    const longName = `${'a'.repeat(120)}.csv`;
    expect(sanitizeBaseName(longName)).toHaveLength(100);
    expect(sanitizeBaseName(longName)).toBe('a'.repeat(100));

    const dotBoundary = `${'a'.repeat(98)}...bbb.csv`;
    expect(sanitizeBaseName(dotBoundary)).toBe('a'.repeat(98));
  });

  it('falls back to sheetsweep when nothing remains', () => {
    expect(sanitizeBaseName('')).toBe('sheetsweep');
    expect(sanitizeBaseName('.csv')).toBe('sheetsweep');
    expect(sanitizeBaseName('***???...csv')).toBe('sheetsweep');
    expect(sanitizeBaseName('   /   ')).toBe('sheetsweep');
  });
});

describe('buildCleanedFileName', () => {
  it('combines sanitized base name with .cleaned.<format>', () => {
    expect(buildCleanedFileName('Q4 Orders: Messy.csv', 'xlsx')).toBe(
      'Q4 Orders Messy.cleaned.xlsx',
    );
    expect(buildCleanedFileName('.tsv', 'csv')).toBe('sheetsweep.cleaned.csv');
  });
});

describe('formatBytes', () => {
  it('formats zero, invalid, byte, KB, MB, and GB values cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(-50)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(15 * 1024)).toBe('15 KB');
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(formatBytes(25.43 * 1024 * 1024)).toBe('25.4 MB');
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2 GB');
  });
});
