import {
  cellKey,
  type ColumnDateReport,
  type DateAmbiguityOrder,
  type DateCellFlag,
  type DateFormatFamily,
  type DateFormatTarget,
  type ParsedCellMeta,
} from './types';
import { cleanWhitespace } from './whitespace';

const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const MIN_EXCEL_SERIAL = 1;
const MAX_EXCEL_SERIAL = 2_958_465; // 9999-12-31
const EXCEL_PHANTOM_LEAP_SERIAL = 60; // Nonexistent 1900-02-29
const MS_PER_DAY = 86_400_000;
const EXCEL_EPOCH_PRE_60 = Date.UTC(1899, 11, 31);
const EXCEL_EPOCH_POST_60 = Date.UTC(1899, 11, 30);

const MIN_DATE_CELLS_FOR_COLUMN = 2;
const MIN_DATE_RATIO_FOR_COLUMN = 0.6;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTH_NAME_MAP: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const ISO_DATE_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const SLASH_DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const DASH_DATE_RE = /^(\d{1,2})-(\d{1,2})-(\d{4})$/;
const DOT_DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;
const NAMED_MDY_RE = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/;
const NAMED_DMY_RE = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?(?:[\s-]+|,\s*)(\d{4})$/;
const NAMED_YMD_RE = /^(\d{4})[\s-]+([A-Za-z]{3,9})\.?[\s-]+(\d{1,2})$/;

type AmbiguousBase = 'slash' | 'dash' | 'dot';

type IntermediateParse =
  | {
      readonly kind: 'fixed';
      readonly family: DateFormatFamily;
      readonly iso: string;
      readonly orderEvidence: 'dmy' | 'mdy' | 'none';
    }
  | {
      readonly kind: 'ambiguous';
      readonly base: AmbiguousBase;
      readonly a: number;
      readonly b: number;
      readonly year: number;
      readonly sameDayMonth: boolean;
    };

export interface AnalyzeDateColumnResult {
  readonly report: ColumnDateReport;
  readonly flags: ReadonlyMap<string, DateCellFlag>;
  readonly unparseable: ReadonlySet<string>;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function toIsoString(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12 || day < 1) {
    return false;
  }
  return day <= daysInMonth(year, month);
}

export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial)) {
    return null;
  }
  const whole = Math.floor(serial);
  if (
    whole < MIN_EXCEL_SERIAL ||
    whole > MAX_EXCEL_SERIAL ||
    whole === EXCEL_PHANTOM_LEAP_SERIAL
  ) {
    return null;
  }

  const baseEpoch =
    whole < EXCEL_PHANTOM_LEAP_SERIAL ? EXCEL_EPOCH_PRE_60 : EXCEL_EPOCH_POST_60;
  const date = new Date(baseEpoch + whole * MS_PER_DAY);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }
  return toIsoString(year, month, day);
}

export function formatIsoDate(iso: string, target: DateFormatTarget): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (match === null) {
    return iso;
  }
  const y = match[1];
  const m = match[2];
  const d = match[3];
  if (y === undefined || m === undefined || d === undefined) {
    return iso;
  }

  switch (target) {
    case 'iso':
      return `${y}-${m}-${d}`;
    case 'us':
      return `${m}/${d}/${y}`;
    case 'eu':
      return `${d}/${m}/${y}`;
    case 'dmy-short': {
      const monthName = SHORT_MONTHS[Number(m) - 1];
      return monthName !== undefined ? `${d} ${monthName} ${y}` : iso;
    }
  }
}

function classifyNumericTriple(
  base: AmbiguousBase,
  a: number,
  b: number,
  year: number,
): IntermediateParse | null {
  const mdyValid = isValidCalendarDate(year, a, b);
  const dmyValid = isValidCalendarDate(year, b, a);

  if (!mdyValid && !dmyValid) {
    return null;
  }
  if (mdyValid && !dmyValid) {
    return {
      kind: 'fixed',
      family: `${base}-mdy`,
      iso: toIsoString(year, a, b),
      orderEvidence: 'mdy',
    };
  }
  if (dmyValid && !mdyValid) {
    return {
      kind: 'fixed',
      family: `${base}-dmy`,
      iso: toIsoString(year, b, a),
      orderEvidence: 'dmy',
    };
  }
  return {
    kind: 'ambiguous',
    base,
    a,
    b,
    year,
    sameDayMonth: a === b,
  };
}

function parseNamedMonth(monthToken: string): number | null {
  return MONTH_NAME_MAP[monthToken.toLowerCase()] ?? null;
}

function parseRawDate(
  cleaned: string,
  meta: ParsedCellMeta | undefined,
): IntermediateParse | null {
  if (meta?.isDateSerial === true && meta.excelSerial !== undefined) {
    const iso = excelSerialToIso(meta.excelSerial);
    if (iso !== null) {
      return {
        kind: 'fixed',
        family: 'excel-serial',
        iso,
        orderEvidence: 'none',
      };
    }
  }

  let match = ISO_DATE_RE.exec(cleaned);
  if (match !== null) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return null;
    }
    return {
      kind: 'fixed',
      family: 'iso',
      iso: toIsoString(year, month, day),
      orderEvidence: 'none',
    };
  }

  match = ISO_DATETIME_RE.exec(cleaned);
  if (match !== null) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
      return null;
    }
    return {
      kind: 'fixed',
      family: 'iso-datetime',
      iso: toIsoString(year, month, day),
      orderEvidence: 'none',
    };
  }

  match = SLASH_DATE_RE.exec(cleaned);
  if (match !== null) {
    return classifyNumericTriple('slash', Number(match[1]), Number(match[2]), Number(match[3]));
  }

  match = DASH_DATE_RE.exec(cleaned);
  if (match !== null) {
    return classifyNumericTriple('dash', Number(match[1]), Number(match[2]), Number(match[3]));
  }

  match = DOT_DATE_RE.exec(cleaned);
  if (match !== null) {
    return classifyNumericTriple('dot', Number(match[1]), Number(match[2]), Number(match[3]));
  }

  match = NAMED_MDY_RE.exec(cleaned);
  if (match !== null && match[1] !== undefined) {
    const month = parseNamedMonth(match[1]);
    const day = Number(match[2]);
    const year = Number(match[3]);
    if (month !== null && isValidCalendarDate(year, month, day)) {
      return {
        kind: 'fixed',
        family: 'named-mdy',
        iso: toIsoString(year, month, day),
        orderEvidence: 'none',
      };
    }
    return null;
  }

  match = NAMED_DMY_RE.exec(cleaned);
  if (match !== null && match[2] !== undefined) {
    const day = Number(match[1]);
    const month = parseNamedMonth(match[2]);
    const year = Number(match[3]);
    if (month !== null && isValidCalendarDate(year, month, day)) {
      return {
        kind: 'fixed',
        family: 'named-dmy',
        iso: toIsoString(year, month, day),
        orderEvidence: 'none',
      };
    }
    return null;
  }

  match = NAMED_YMD_RE.exec(cleaned);
  if (match !== null && match[2] !== undefined) {
    const year = Number(match[1]);
    const month = parseNamedMonth(match[2]);
    const day = Number(match[3]);
    if (month !== null && isValidCalendarDate(year, month, day)) {
      return {
        kind: 'fixed',
        family: 'named-ymd',
        iso: toIsoString(year, month, day),
        orderEvidence: 'none',
      };
    }
    return null;
  }

  return null;
}

interface ParsedEntry {
  readonly rowIndex: number;
  readonly raw: string;
  readonly parsed: IntermediateParse;
}

export function analyzeDateColumn(
  rows: readonly (readonly string[])[],
  colIndex: number,
  cellMeta: ReadonlyMap<string, ParsedCellMeta>,
  target: DateFormatTarget,
  ambiguity: DateAmbiguityOrder,
): AnalyzeDateColumnResult {
  const parsedEntries: ParsedEntry[] = [];
  const unparseableRows: number[] = [];
  let nonEmptyCount = 0;
  let dmyEvidence = 0;
  let mdyEvidence = 0;

  for (let r = 0; r < rows.length; r++) {
    const raw = rows[r]?.[colIndex] ?? '';
    const cleaned = cleanWhitespace(raw, false);
    if (cleaned.length === 0) {
      continue;
    }

    nonEmptyCount++;
    const parsed = parseRawDate(cleaned, cellMeta.get(cellKey(r, colIndex)));
    if (parsed === null) {
      unparseableRows.push(r);
      continue;
    }

    if (parsed.kind === 'fixed') {
      if (parsed.orderEvidence === 'dmy') {
        dmyEvidence++;
      } else if (parsed.orderEvidence === 'mdy') {
        mdyEvidence++;
      }
    }
    parsedEntries.push({ rowIndex: r, raw, parsed });
  }

  const isDateColumn =
    parsedEntries.length >= MIN_DATE_CELLS_FOR_COLUMN &&
    nonEmptyCount > 0 &&
    parsedEntries.length / nonEmptyCount >= MIN_DATE_RATIO_FOR_COLUMN;

  if (!isDateColumn) {
    return {
      report: {
        colIndex,
        isDateColumn: false,
        isMixed: false,
        resolvedOrder: 'none',
        familyCounts: {},
        dominantFamily: null,
        parsedCount: parsedEntries.length,
        unparseableCount: 0,
        ambiguousCount: 0,
      },
      flags: new Map(),
      unparseable: new Set(),
    };
  }

  let resolvedOrder: 'dmy' | 'mdy' | 'none';
  let interpretOrder: 'dmy' | 'mdy';
  if (ambiguity === 'dmy') {
    resolvedOrder = 'dmy';
    interpretOrder = 'dmy';
  } else if (ambiguity === 'mdy') {
    resolvedOrder = 'mdy';
    interpretOrder = 'mdy';
  } else if (dmyEvidence > mdyEvidence) {
    resolvedOrder = 'dmy';
    interpretOrder = 'dmy';
  } else if (mdyEvidence > dmyEvidence) {
    resolvedOrder = 'mdy';
    interpretOrder = 'mdy';
  } else {
    resolvedOrder = 'none';
    interpretOrder = 'mdy';
  }

  const flags = new Map<string, DateCellFlag>();
  const familyCounts: Partial<Record<DateFormatFamily, number>> = {};
  const effectiveFamilies = new Set<DateFormatFamily>();
  let ambiguousCount = 0;

  for (const entry of parsedEntries) {
    let family: DateFormatFamily;
    let effectiveFamily: DateFormatFamily;
    let iso: string;
    let ambiguous: boolean;

    if (entry.parsed.kind === 'fixed') {
      family = entry.parsed.family;
      effectiveFamily = family;
      iso = entry.parsed.iso;
      ambiguous = false;
    } else {
      family = `${entry.parsed.base}-ambiguous`;
      effectiveFamily = `${entry.parsed.base}-${interpretOrder}`;
      iso =
        interpretOrder === 'dmy'
          ? toIsoString(entry.parsed.year, entry.parsed.b, entry.parsed.a)
          : toIsoString(entry.parsed.year, entry.parsed.a, entry.parsed.b);
      ambiguous = !entry.parsed.sameDayMonth && resolvedOrder === 'none';
      if (ambiguous) {
        ambiguousCount++;
      }
    }

    familyCounts[family] = (familyCounts[family] ?? 0) + 1;
    effectiveFamilies.add(effectiveFamily);

    flags.set(cellKey(entry.rowIndex, colIndex), {
      family,
      raw: entry.raw,
      iso,
      ambiguous,
      formatted: formatIsoDate(iso, target),
    });
  }

  const unparseable = new Set<string>();
  for (const rowIndex of unparseableRows) {
    unparseable.add(cellKey(rowIndex, colIndex));
  }

  let dominantFamily: DateFormatFamily | null = null;
  let dominantCount = -1;
  for (const familyKey of Object.keys(familyCounts) as DateFormatFamily[]) {
    const count = familyCounts[familyKey] ?? 0;
    if (count > dominantCount) {
      dominantCount = count;
      dominantFamily = familyKey;
    }
  }

  return {
    report: {
      colIndex,
      isDateColumn: true,
      isMixed: effectiveFamilies.size >= 2,
      resolvedOrder,
      familyCounts,
      dominantFamily,
      parsedCount: parsedEntries.length,
      unparseableCount: unparseable.size,
      ambiguousCount,
    },
    flags,
    unparseable,
  };
}
