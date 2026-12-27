import { type ExportFormat, type SourceFileFormat } from '../core/types';

export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
export const WARN_FILE_SIZE_BYTES = 15 * 1024 * 1024;
export const MAX_ROWS = 100_000;
export const MAX_COLUMNS = 500;

export const SUPPORTED_EXTENSIONS = [
  '.csv',
  '.tsv',
  '.txt',
  '.xlsx',
  '.xls',
  '.xlsm',
  '.ods',
] as const;

export type FileValidationResult =
  | {
      readonly ok: true;
      readonly format: SourceFileFormat;
      readonly warning: string | null;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

const EXTENSION_FORMAT_MAP: Readonly<Record<string, SourceFileFormat>> = {
  '.csv': 'csv',
  '.tsv': 'tsv',
  '.txt': 'csv',
  '.xlsx': 'xlsx',
  '.xls': 'xls',
  '.xlsm': 'xlsm',
  '.ods': 'ods',
};

const MAX_BASE_NAME_LENGTH = 100;
const FALLBACK_BASE_NAME = 'sheetsweep';
const RESERVED_WINDOWS_CHARS_RE = /[<>:"/\\|?*]/g;
const COLLAPSE_WHITESPACE_RE = /\s+/g;

/**
 * Plain signed decimal/grouped/scientific/percent literals that are NOT
 * spreadsheet formula-injection payloads (e.g. `-42`, `+1,234.50`, `-12.5%`,
 * `-1.2e-4`, `+.5`). Split into two linear-time patterns to avoid backtracking.
 */
const PLAIN_NUMBER_RE = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?%?$/;
const LEADING_DOT_NUMBER_RE = /^[+-]?\.\d+(?:[eE][+-]?\d+)?%?$/;

function extractExtension(fileName: string): string {
  const slashIndex = Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\'));
  const baseName = slashIndex >= 0 ? fileName.slice(slashIndex + 1) : fileName;
  const dotIndex = baseName.lastIndexOf('.');
  if (dotIndex < 0) {
    return '';
  }
  return baseName.slice(dotIndex).toLowerCase();
}

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input.charAt(i);
    }
  }
  return out;
}

export function detectFileFormat(fileName: string): SourceFileFormat | null {
  const ext = extractExtension(fileName);
  return EXTENSION_FORMAT_MAP[ext] ?? null;
}

export function validateFileInput(fileName: string, sizeBytes: number): FileValidationResult {
  const format = detectFileFormat(fileName);
  if (format === null) {
    return {
      ok: false,
      error: `Unsupported file format. Accepted extensions: ${SUPPORTED_EXTENSIONS.join(', ')}.`,
    };
  }

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      ok: false,
      error: 'The selected file is empty (0 bytes).',
    };
  }

  if (sizeBytes > MAX_FILE_SIZE_BYTES) {
    return {
      ok: false,
      error: `File size (${formatBytes(sizeBytes)}) exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} limit.`,
    };
  }

  if (sizeBytes > WARN_FILE_SIZE_BYTES) {
    return {
      ok: true,
      format,
      warning: `Large file (${formatBytes(sizeBytes)}) detected. Local processing may take a few seconds.`,
    };
  }

  return { ok: true, format, warning: null };
}

/**
 * Checks OWASP CWE-1236 spreadsheet formula-injection risk.
 *
 * Rules:
 * - Already-quoted text starting with `'` is treated as neutralized (`false`).
 * - Empty or whitespace-only cells return `false`.
 * - Non-empty cells whose raw value starts with `\t` or `\r` return `true`.
 * - Cells whose trimmed value starts with `=`, `+`, `-`, or `@` return `true`
 *   unless the trimmed value is a plain finite signed number (optionally grouped
 *   with thousands separators, scientific notation, or trailing `%`).
 *
 * Examples flagged as risky: `=1+1`, `=SUM(A1:A2)`, `@SUM(1)`, `+cmd|...`,
 * `-2+3`, `\t=cmd`, `  =HYPERLINK(...)`.
 */
export function isFormulaInjectionRisk(value: string): boolean {
  if (value.length === 0 || value.startsWith("'")) {
    return false;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return false;
  }

  const rawFirst = value.charAt(0);
  if (rawFirst === '\t' || rawFirst === '\r') {
    return true;
  }

  const trimmedFirst = trimmed.charAt(0);
  if (
    trimmedFirst !== '=' &&
    trimmedFirst !== '+' &&
    trimmedFirst !== '-' &&
    trimmedFirst !== '@'
  ) {
    return false;
  }

  if (trimmedFirst === '+' || trimmedFirst === '-') {
    return !PLAIN_NUMBER_RE.test(trimmed) && !LEADING_DOT_NUMBER_RE.test(trimmed);
  }

  return true;
}

export function neutralizeFormulaCell(value: string): string {
  if (value.startsWith("'")) {
    return value;
  }
  return isFormulaInjectionRisk(value) ? `'${value}` : value;
}

export function sanitizeBaseName(name: string): string {
  const slashIndex = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  const filePart = slashIndex >= 0 ? name.slice(slashIndex + 1) : name;
  const dotIndex = filePart.lastIndexOf('.');
  const withoutExtension =
    dotIndex > 0 ? filePart.slice(0, dotIndex) : dotIndex === 0 ? '' : filePart;

  const cleaned = stripControlChars(withoutExtension)
    .replace(RESERVED_WINDOWS_CHARS_RE, '')
    .replace(COLLAPSE_WHITESPACE_RE, ' ')
    .trim()
    .slice(0, MAX_BASE_NAME_LENGTH)
    .trim()
    .replace(/\.+$/, '');

  return cleaned.length > 0 ? cleaned : FALLBACK_BASE_NAME;
}

export function buildCleanedFileName(originalName: string, format: ExportFormat): string {
  return `${sanitizeBaseName(originalName)}.cleaned.${format}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB'] as const;
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }

  const unit = units[unitIndex] ?? 'GB';
  if (unitIndex === 0) {
    return `${Math.round(value)} ${unit}`;
  }
  const decimals = value >= 10 ? 1 : 2;
  return `${Number(value.toFixed(decimals))} ${unit}`;
}
