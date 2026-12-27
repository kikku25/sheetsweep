export type SourceFileFormat = 'csv' | 'tsv' | 'xlsx' | 'xls' | 'xlsm' | 'ods';

export type ExportFormat = 'csv' | 'xlsx' | 'tsv';

export type DuplicateStrategy = 'first' | 'last';

export type DateFormatTarget = 'iso' | 'us' | 'eu' | 'dmy-short';

export type DateAmbiguityOrder = 'auto' | 'dmy' | 'mdy';

export type DateFormatFamily =
  | 'iso'
  | 'iso-datetime'
  | 'slash-mdy'
  | 'slash-dmy'
  | 'slash-ambiguous'
  | 'dash-dmy'
  | 'dash-mdy'
  | 'dash-ambiguous'
  | 'dot-dmy'
  | 'dot-mdy'
  | 'dot-ambiguous'
  | 'named-mdy'
  | 'named-dmy'
  | 'named-ymd'
  | 'excel-serial';

export type WhitespaceIssueKind =
  'leading' | 'trailing' | 'nbsp' | 'zero-width' | 'internal-multi';

export type CellDiffReason = 'whitespace' | 'date' | 'formula';

export type IssueFilter =
  'all' | 'issues' | 'duplicates' | 'dates' | 'whitespace' | 'empty-cols' | 'formulas';

export type ViewMode = 'inspect' | 'cleaned' | 'original';

export interface ParsedCellMeta {
  readonly excelSerial?: number;
  readonly isDateSerial?: boolean;
  readonly numericValue?: number;
}

export interface ParsedSheet {
  readonly name: string;
  readonly headers: readonly string[];
  readonly headerPresent: readonly boolean[];
  readonly rows: readonly (readonly string[])[];
  readonly cellMeta: ReadonlyMap<string, ParsedCellMeta>;
  readonly detectedDelimiter: string | null;
  readonly hadBom: boolean;
  readonly lineEnding: '\r\n' | '\n' | null;
}

export interface ParsedWorkbook {
  readonly fileName: string;
  readonly fileSizeBytes: number;
  readonly format: SourceFileFormat;
  readonly sheets: readonly ParsedSheet[];
  readonly activeSheetIndex: number;
  readonly truncated: boolean;
  readonly warnings: readonly string[];
}

export interface CleanOptions {
  readonly removeDuplicates: boolean;
  readonly duplicateStrategy: DuplicateStrategy;
  readonly duplicateCaseInsensitive: boolean;
  readonly duplicateTrimBeforeMatch: boolean;
  readonly normalizeDates: boolean;
  readonly dateTarget: DateFormatTarget;
  readonly dateAmbiguity: DateAmbiguityOrder;
  readonly trimWhitespace: boolean;
  readonly collapseInternalWhitespace: boolean;
  readonly dropEmptyColumns: boolean;
  readonly dropEmptyRows: boolean;
  readonly neutralizeFormulas: boolean;
}

export interface ExportOptions {
  readonly format: ExportFormat;
  readonly includeBom: boolean;
  readonly lineEnding: '\r\n' | '\n';
}

export interface WhitespaceCellFlag {
  readonly kinds: readonly WhitespaceIssueKind[];
  readonly raw: string;
  readonly trimmed: string;
}

export interface DateCellFlag {
  readonly family: DateFormatFamily;
  readonly raw: string;
  readonly iso: string;
  readonly ambiguous: boolean;
  readonly formatted: string;
}

export interface ColumnDateReport {
  readonly colIndex: number;
  readonly isDateColumn: boolean;
  readonly isMixed: boolean;
  readonly resolvedOrder: 'dmy' | 'mdy' | 'none';
  readonly familyCounts: Readonly<Partial<Record<DateFormatFamily, number>>>;
  readonly dominantFamily: DateFormatFamily | null;
  readonly parsedCount: number;
  readonly unparseableCount: number;
  readonly ambiguousCount: number;
}

export interface ColumnAnalysis {
  readonly colIndex: number;
  readonly letter: string;
  readonly name: string;
  readonly headerPresent: boolean;
  readonly isEmpty: boolean;
  readonly isCompletelyEmpty: boolean;
  readonly nonEmptyCount: number;
  readonly whitespaceCount: number;
  readonly formulaRiskCount: number;
  readonly dateReport: ColumnDateReport;
}

export interface RowAnalysis {
  readonly rowIndex: number;
  readonly isEmpty: boolean;
  readonly duplicateGroupId: number | null;
  readonly isDuplicate: boolean;
  readonly isDuplicateRemoved: boolean;
  readonly hasWhitespaceIssue: boolean;
  readonly hasDateMismatch: boolean;
  readonly hasUnparseableDate: boolean;
  readonly hasFormulaRisk: boolean;
  readonly hasAnyIssue: boolean;
}

export interface DuplicateGroup {
  readonly groupId: number;
  readonly rowIndices: readonly number[];
  readonly keptRowIndex: number;
  readonly removedRowIndices: readonly number[];
}

export interface IssueSummary {
  readonly totalRows: number;
  readonly totalColumns: number;
  readonly duplicateGroupCount: number;
  readonly duplicateRowCount: number;
  readonly duplicateRemovedCount: number;
  readonly mixedDateColumnCount: number;
  readonly dateCellsToNormalize: number;
  readonly unparseableDateCells: number;
  readonly whitespaceCellCount: number;
  readonly trailingWhitespaceCellCount: number;
  readonly emptyColumnCount: number;
  readonly emptyRowCount: number;
  readonly formulaRiskCellCount: number;
  readonly totalIssueCount: number;
  readonly analysisMs: number;
}

export interface SheetAnalysis {
  readonly columns: readonly ColumnAnalysis[];
  readonly rows: readonly RowAnalysis[];
  readonly duplicateGroups: readonly DuplicateGroup[];
  readonly whitespaceFlags: ReadonlyMap<string, WhitespaceCellFlag>;
  readonly dateFlags: ReadonlyMap<string, DateCellFlag>;
  readonly unparseableDates: ReadonlySet<string>;
  readonly formulaRiskCells: ReadonlySet<string>;
  readonly emptyColumnIndices: readonly number[];
  readonly emptyRowIndices: readonly number[];
  readonly mixedDateColumnIndices: readonly number[];
  readonly summary: IssueSummary;
}

export interface CellDiff {
  readonly rowIndex: number;
  readonly colIndex: number;
  readonly before: string;
  readonly after: string;
  readonly reasons: readonly CellDiffReason[];
}

export interface CleaningStats {
  readonly rowsBefore: number;
  readonly rowsAfter: number;
  readonly colsBefore: number;
  readonly colsAfter: number;
  readonly duplicatesRemoved: number;
  readonly emptyRowsRemoved: number;
  readonly emptyColsRemoved: number;
  readonly cellsTrimmed: number;
  readonly datesNormalized: number;
  readonly formulasNeutralized: number;
  readonly totalChanges: number;
}

export interface CleanedResult {
  readonly headers: readonly string[];
  readonly headerPresent: readonly boolean[];
  readonly rows: readonly (readonly string[])[];
  readonly keptRowIndices: readonly number[];
  readonly keptColIndices: readonly number[];
  readonly removedRowIndices: ReadonlySet<number>;
  readonly removedColIndices: ReadonlySet<number>;
  readonly cellDiffs: ReadonlyMap<string, CellDiff>;
  readonly sampleChanges: readonly CellDiff[];
  readonly stats: CleaningStats;
  readonly appliedOptions: CleanOptions;
}

export function cellKey(rowIndex: number, colIndex: number): string {
  return `${rowIndex}:${colIndex}`;
}

export const DEFAULT_CLEAN_OPTIONS: CleanOptions = {
  removeDuplicates: true,
  duplicateStrategy: 'first',
  duplicateCaseInsensitive: true,
  duplicateTrimBeforeMatch: true,
  normalizeDates: true,
  dateTarget: 'iso',
  dateAmbiguity: 'auto',
  trimWhitespace: true,
  collapseInternalWhitespace: false,
  dropEmptyColumns: true,
  dropEmptyRows: true,
  neutralizeFormulas: false,
};

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  format: 'csv',
  includeBom: true,
  lineEnding: '\r\n',
};
