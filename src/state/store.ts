import {
  type CleanOptions,
  type CleanedResult,
  DEFAULT_CLEAN_OPTIONS,
  DEFAULT_EXPORT_OPTIONS,
  type ExportOptions,
  type IssueFilter,
  type ParsedSheet,
  type ParsedWorkbook,
  type SheetAnalysis,
  type ViewMode,
  analyzeSheet,
  cleanSheet,
} from '../core/index';

export type ThemeMode = 'light' | 'dark';

export interface AppState {
  readonly workbook: ParsedWorkbook | null;
  readonly options: CleanOptions;
  readonly exportOptions: ExportOptions;
  readonly viewMode: ViewMode;
  readonly filter: IssueFilter;
  readonly searchQuery: string;
  readonly theme: ThemeMode;
  readonly summaryOpen: boolean;
  readonly error: string | null;
  readonly loading: boolean;
  readonly toast: string | null;
  readonly activeSheet: ParsedSheet | null;
  readonly analysis: SheetAnalysis | null;
  readonly cleaned: CleanedResult | null;
  readonly revision: number;
  readonly scrollResetToken: number;
}

export type StoreListener = (state: AppState) => void;

const THEME_STORAGE_KEY = 'sheetsweep.theme';
const TOAST_DURATION_MS = 2800;

function readInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access failures in restricted environments.
  }

  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function persistTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access failures.
  }
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
}

export class AppStore {
  private state: AppState;
  private readonly listeners = new Set<StoreListener>();
  private toastTimer: number | null = null;

  private memoWorkbook: ParsedWorkbook | null = null;
  private memoSheetIndex = -1;
  private memoOptions: CleanOptions | null = null;
  private memoAnalysis: SheetAnalysis | null = null;
  private memoCleaned: CleanedResult | null = null;

  constructor() {
    const theme = readInitialTheme();
    applyThemeToDocument(theme);
    this.state = {
      workbook: null,
      options: DEFAULT_CLEAN_OPTIONS,
      exportOptions: DEFAULT_EXPORT_OPTIONS,
      viewMode: 'inspect',
      filter: 'all',
      searchQuery: '',
      theme,
      summaryOpen: false,
      error: null,
      loading: false,
      toast: null,
      activeSheet: null,
      analysis: null,
      cleaned: null,
      revision: 0,
      scrollResetToken: 0,
    };
  }

  public getState(): AppState {
    return this.state;
  }

  public subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public loadWorkbook(workbook: ParsedWorkbook): void {
    // Match default export format to the source file so compressed Excel files don't silently expand to CSV.
    const defaultFormat =
      workbook.format === 'tsv' ? 'tsv' : workbook.format === 'csv' ? 'csv' : 'xlsx';
    this.commit(
      {
        workbook,
        options: DEFAULT_CLEAN_OPTIONS,
        exportOptions: {
          ...this.state.exportOptions,
          format: defaultFormat,
        },
        viewMode: 'inspect',
        filter: 'all',
        searchQuery: '',
        summaryOpen: false,
        error: null,
        loading: false,
      },
      true,
    );
  }

  public setActiveSheet(sheetIndex: number): void {
    const wb = this.state.workbook;
    if (!wb || sheetIndex < 0 || sheetIndex >= wb.sheets.length) return;
    if (wb.activeSheetIndex === sheetIndex) return;
    this.commit(
      {
        workbook: { ...wb, activeSheetIndex: sheetIndex },
        filter: 'all',
        searchQuery: '',
      },
      true,
    );
  }

  public updateOptions(patch: Partial<CleanOptions>): void {
    this.commit({ options: { ...this.state.options, ...patch } }, false);
  }

  public cleanAll(): void {
    this.commit(
      {
        options: {
          ...this.state.options,
          removeDuplicates: true,
          normalizeDates: true,
          trimWhitespace: true,
          dropEmptyColumns: true,
          dropEmptyRows: true,
        },
      },
      false,
    );
    this.showToast('Enabled all 5 core cleaning rules');
  }

  public resetOptions(): void {
    this.commit(
      {
        options: {
          ...this.state.options,
          removeDuplicates: false,
          normalizeDates: false,
          trimWhitespace: false,
          dropEmptyColumns: false,
          dropEmptyRows: false,
          neutralizeFormulas: false,
        },
      },
      false,
    );
    this.showToast('All cleaning toggles turned off');
  }

  public updateExportOptions(patch: Partial<ExportOptions>): void {
    this.commit({ exportOptions: { ...this.state.exportOptions, ...patch } }, false);
  }

  public setViewMode(viewMode: ViewMode): void {
    if (this.state.viewMode === viewMode) return;
    this.commit({ viewMode }, true);
  }

  public setFilter(filter: IssueFilter): void {
    if (this.state.filter === filter) return;
    this.commit({ filter }, true);
  }

  public setSearchQuery(searchQuery: string): void {
    if (this.state.searchQuery === searchQuery) return;
    this.commit({ searchQuery }, true);
  }

  public toggleTheme(): void {
    const next: ThemeMode = this.state.theme === 'dark' ? 'light' : 'dark';
    persistTheme(next);
    applyThemeToDocument(next);
    this.commit({ theme: next }, false);
  }

  public toggleSummary(): void {
    this.commit({ summaryOpen: !this.state.summaryOpen }, false);
  }

  public resetFile(): void {
    this.memoWorkbook = null;
    this.memoSheetIndex = -1;
    this.memoOptions = null;
    this.memoAnalysis = null;
    this.memoCleaned = null;
    this.commit(
      {
        workbook: null,
        viewMode: 'inspect',
        filter: 'all',
        searchQuery: '',
        summaryOpen: false,
        error: null,
        loading: false,
      },
      true,
    );
  }

  public setError(error: string | null): void {
    this.commit({ error, loading: false }, false);
  }

  public setLoading(loading: boolean): void {
    this.commit({ loading, error: loading ? null : this.state.error }, false);
  }

  public showToast(message: string): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.commit({ toast: message }, false);
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = null;
      this.commit({ toast: null }, false);
    }, TOAST_DURATION_MS);
  }

  public dispose(): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.listeners.clear();
  }

  private recomputeIfNeeded(
    workbook: ParsedWorkbook | null,
    options: CleanOptions,
  ): {
    activeSheet: ParsedSheet | null;
    analysis: SheetAnalysis | null;
    cleaned: CleanedResult | null;
  } {
    if (!workbook) {
      this.memoWorkbook = null;
      this.memoSheetIndex = -1;
      this.memoOptions = null;
      this.memoAnalysis = null;
      this.memoCleaned = null;
      return { activeSheet: null, analysis: null, cleaned: null };
    }

    const sheet = workbook.sheets[workbook.activeSheetIndex] ?? workbook.sheets[0] ?? null;
    if (!sheet) {
      return { activeSheet: null, analysis: null, cleaned: null };
    }

    const cacheHit =
      this.memoWorkbook === workbook &&
      this.memoSheetIndex === workbook.activeSheetIndex &&
      this.memoOptions === options &&
      this.memoAnalysis !== null &&
      this.memoCleaned !== null;

    if (!cacheHit) {
      const analysis = analyzeSheet(sheet, options);
      const cleaned = cleanSheet(sheet, analysis, options);
      this.memoWorkbook = workbook;
      this.memoSheetIndex = workbook.activeSheetIndex;
      this.memoOptions = options;
      this.memoAnalysis = analysis;
      this.memoCleaned = cleaned;
    }

    return {
      activeSheet: sheet,
      analysis: this.memoAnalysis,
      cleaned: this.memoCleaned,
    };
  }

  private commit(patch: Partial<AppState>, resetScroll: boolean): void {
    const nextWorkbook = patch.workbook !== undefined ? patch.workbook : this.state.workbook;
    const nextOptions = patch.options !== undefined ? patch.options : this.state.options;
    const derived = this.recomputeIfNeeded(nextWorkbook, nextOptions);

    this.state = {
      ...this.state,
      ...patch,
      activeSheet: derived.activeSheet,
      analysis: derived.analysis,
      cleaned: derived.cleaned,
      revision: this.state.revision + 1,
      scrollResetToken: resetScroll
        ? this.state.scrollResetToken + 1
        : this.state.scrollResetToken,
    };

    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
