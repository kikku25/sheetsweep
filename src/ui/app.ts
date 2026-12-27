import {
  type CleanOptions,
  type DateAmbiguityOrder,
  type DateFormatTarget,
  type DuplicateStrategy,
  type ExportFormat,
  type IssueFilter,
  type ParsedWorkbook,
  SAMPLE_FILE_NAME,
  SUPPORTED_EXTENSIONS,
  type ViewMode,
  buildCleanedFileName,
  buildExportBlob,
  buildReportJson,
  buildSampleWorkbook,
  formatBytes,
  parseFile,
  serializeCleanedToCsv,
  validateFileInput,
} from '../core/index';
import { AppStore, type AppState } from '../state/store';
import { type DomChild, el } from './dom';
import {
  createLogoMark,
  iconAlert,
  iconCheck,
  iconChevron,
  iconCopy,
  iconDownload,
  iconFileJson,
  iconMoon,
  iconRotateCcw,
  iconSearch,
  iconShield,
  iconSparkles,
  iconSun,
  iconTrash,
  iconUpload,
  iconX,
} from './icons';
import { VirtualGrid } from './virtualGrid';

type BooleanToggleKey =
  | 'removeDuplicates'
  | 'normalizeDates'
  | 'trimWhitespace'
  | 'dropEmptyColumns'
  | 'dropEmptyRows'
  | 'neutralizeFormulas';

const FORMAT_LABELS: Readonly<Record<ExportFormat, string>> = {
  csv: '.csv',
  xlsx: '.xlsx',
  tsv: '.tsv',
};

const VIEW_MODE_ITEMS: readonly { readonly id: ViewMode; readonly label: string }[] = [
  { id: 'inspect', label: 'Inspect & Diff' },
  { id: 'cleaned', label: 'Cleaned Output' },
  { id: 'original', label: 'Original' },
];

const FILTER_ITEMS: readonly { readonly id: IssueFilter; readonly label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'issues', label: 'Flagged' },
  { id: 'duplicates', label: 'Duplicates' },
  { id: 'dates', label: 'Dates' },
  { id: 'whitespace', label: 'Whitespace' },
  { id: 'empty-cols', label: 'Empty Cols' },
  { id: 'formulas', label: 'Formulas' },
];

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = el('a', { attrs: { href: url, download: fileName } });
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

function toggleBooleanOption(
  options: CleanOptions,
  key: BooleanToggleKey,
): Partial<CleanOptions> {
  switch (key) {
    case 'removeDuplicates':
      return { removeDuplicates: !options.removeDuplicates };
    case 'normalizeDates':
      return { normalizeDates: !options.normalizeDates };
    case 'trimWhitespace':
      return { trimWhitespace: !options.trimWhitespace };
    case 'dropEmptyColumns':
      return { dropEmptyColumns: !options.dropEmptyColumns };
    case 'dropEmptyRows':
      return { dropEmptyRows: !options.dropEmptyRows };
    case 'neutralizeFormulas':
      return { neutralizeFormulas: !options.neutralizeFormulas };
  }
}

function fmtNum(n: number): string {
  return n.toLocaleString();
}

export function mountApp(root: HTMLElement): () => void {
  const store = new AppStore();
  let grid: VirtualGrid | null = null;
  let lastScrollResetToken = -1;
  let lastWorkspaceWorkbook: ParsedWorkbook | null = null;
  let lastRenderedView: 'landing' | 'workspace' | null = null;

  // Persistent hidden file input for both landing & header actions
  const fileInput = el('input', {
    type: 'file',
    className: 'sr-only',
    accept: SUPPORTED_EXTENSIONS.join(','),
    attrs: { 'data-testid': 'file-input', 'aria-label': 'Choose a spreadsheet file' },
    on: {
      change: () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (file) {
          void handleSelectedFile(file);
        }
      },
    },
  });

  async function handleSelectedFile(file: File): Promise<void> {
    const check = validateFileInput(file.name, file.size);
    if (!check.ok) {
      store.setError(check.error);
      return;
    }
    store.setLoading(true);
    try {
      const wb = await parseFile(file);
      store.loadWorkbook(wb);
      store.showToast(`Loaded ${wb.fileName} (${fmtNum(wb.sheets[0]?.rows.length ?? 0)} rows)`);
    } catch (err) {
      const message =
        err instanceof Error && err.message.length > 0
          ? err.message
          : 'Could not read this file. Make sure it is a valid CSV, TSV, or Excel workbook.';
      store.setError(message);
    }
  }

  function handleLoadSample(): void {
    store.setLoading(true);
    try {
      const wb = buildSampleWorkbook();
      store.loadWorkbook(wb);
      store.showToast(`Loaded ${SAMPLE_FILE_NAME}`);
    } catch {
      store.setError('Failed to build sample workbook.');
    }
  }

  function handleDownload(): void {
    const st = store.getState();
    if (!st.workbook || !st.activeSheet || !st.cleaned) return;
    try {
      const blob = buildExportBlob(st.cleaned, st.exportOptions, st.activeSheet.name);
      const outName = buildCleanedFileName(st.workbook.fileName, st.exportOptions.format);
      triggerDownload(blob, outName);
      store.showToast(`Downloaded ${outName}`);
    } catch {
      store.setError('Could not generate the export file. Try CSV format instead.');
    }
  }

  async function handleCopyCsv(): Promise<void> {
    const st = store.getState();
    if (!st.cleaned) return;
    const copyFormat = st.exportOptions.format === 'tsv' ? 'tsv' : 'csv';
    const text = serializeCleanedToCsv(st.cleaned, {
      ...st.exportOptions,
      format: copyFormat,
      includeBom: false,
    });
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(text);
      store.showToast(`Copied cleaned ${copyFormat.toUpperCase()} to clipboard`);
    } catch {
      store.showToast('Clipboard blocked — use Download instead');
    }
  }

  function handleDownloadReport(): void {
    const st = store.getState();
    if (!st.workbook || !st.activeSheet || !st.analysis || !st.cleaned) return;
    try {
      const json = buildReportJson(
        st.workbook.fileName,
        st.activeSheet.name,
        st.analysis,
        st.cleaned,
      );
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const base = buildCleanedFileName(st.workbook.fileName, 'csv').replace(
        /\.cleaned\.csv$/,
        '',
      );
      const fileName = `${base}.sweep-report.json`;
      triggerDownload(blob, fileName);
      store.showToast(`Downloaded ${fileName}`);
    } catch {
      store.setError('Could not generate cleaning report JSON.');
    }
  }

  // ---------------- Persistent Shell ----------------

  const themeBtn = el('button', {
    type: 'button',
    className: 'icon-btn',
    attrs: { 'data-testid': 'theme-toggle', 'aria-label': 'Toggle color theme' },
    on: { click: () => store.toggleTheme() },
  });

  const newFileBtn = el(
    'button',
    {
      type: 'button',
      className: 'btn btn-sm',
      attrs: { 'data-testid': 'new-file-btn' },
      on: { click: () => store.resetFile() },
    },
    [iconTrash(13), 'New File'],
  );

  const header = el('header', { className: 'app-header' }, [
    el('div', { className: 'header-inner' }, [
      el(
        'a',
        {
          className: 'brand',
          attrs: { href: '#', 'aria-label': 'SheetSweep home' },
          on: {
            click: (ev) => {
              ev.preventDefault();
              if (store.getState().workbook) {
                store.resetFile();
              }
            },
          },
        },
        [
          createLogoMark(),
          el('span', { className: 'brand-text' }, [
            el('span', { className: 'brand-name' }, ['SheetSweep']),
            el('span', { className: 'brand-tagline' }, ['CSV & Excel quick-cleaner']),
          ]),
        ],
      ),
      el('div', { className: 'header-actions' }, [
        el(
          'span',
          {
            className: 'trust-badge',
            title: 'All parsing, analysis, cleaning, and exports run locally in your browser',
            attrs: { 'aria-label': '100% Local, Zero Uploads' },
          },
          [
            iconShield(14),
            el('span', { className: 'trust-badge-text' }, ['100% Local · Zero Uploads']),
          ],
        ),
        newFileBtn,
        themeBtn,
      ]),
    ]),
  ]);

  const errorBannerSlot = el('div', { attrs: { 'aria-live': 'polite' } });
  const viewSlot = el('div');

  const main = el('main', { className: 'app-main' }, [fileInput, errorBannerSlot, viewSlot]);

  const footer = el('footer', { className: 'app-footer' }, [
    el('span', {}, ['SheetSweep runs strictly client-side with zero network requests.']),
    el('span', {}, ['Supports CSV, TSV, TXT, XLSX, XLS, XLSM, and ODS']),
  ]);

  const toastEl = el('div', {
    className: 'toast',
    role: 'status',
    attrs: { 'aria-live': 'polite', 'data-testid': 'toast' },
  });
  toastEl.style.display = 'none';

  const shell = el('div', { className: 'app-shell' }, [header, main, footer, toastEl]);
  root.replaceChildren(shell);

  // ---------------- Landing View Builder ----------------

  let landingDropzone: HTMLElement | null = null;
  let landingIconWrap: HTMLElement | null = null;
  let landingHeading: HTMLElement | null = null;

  function buildLandingView(): HTMLElement {
    let dragDepth = 0;

    landingIconWrap = el('div', { className: 'dropzone-icon-wrap' }, [iconUpload(24)]);
    landingHeading = el('h2', { className: 'dropzone-heading' }, [
      'Drop your spreadsheet here',
    ]);

    const chooseBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-primary btn-lg',
        on: {
          click: (ev) => {
            ev.stopPropagation();
            fileInput.click();
          },
        },
      },
      [iconUpload(16), 'Choose File'],
    );

    const sampleBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-lg',
        attrs: { 'data-testid': 'sample-btn' },
        on: {
          click: (ev) => {
            ev.stopPropagation();
            handleLoadSample();
          },
        },
      },
      [iconSparkles(15), 'Try sample messy file'],
    );

    const dropzone = el(
      'div',
      {
        className: 'dropzone',
        role: 'button',
        tabIndex: 0,
        attrs: {
          'data-testid': 'dropzone',
          'aria-label': 'Drop a CSV, TSV, or Excel file here, or press Enter to browse',
        },
        on: {
          click: () => {
            if (!store.getState().loading) {
              fileInput.click();
            }
          },
          keydown: (ev) => {
            const kev = ev as KeyboardEvent;
            if (kev.key === 'Enter' || kev.key === ' ') {
              kev.preventDefault();
              fileInput.click();
            }
          },
          dragenter: (ev) => {
            ev.preventDefault();
            dragDepth += 1;
            dropzone.classList.add('is-dragover');
          },
          dragover: (ev) => {
            ev.preventDefault();
            const dev = ev as DragEvent;
            if (dev.dataTransfer) {
              dev.dataTransfer.dropEffect = 'copy';
            }
            dropzone.classList.add('is-dragover');
          },
          dragleave: () => {
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0) {
              dropzone.classList.remove('is-dragover');
            }
          },
          drop: (ev) => {
            ev.preventDefault();
            dragDepth = 0;
            dropzone.classList.remove('is-dragover');
            const dev = ev as DragEvent;
            const file = dev.dataTransfer?.files?.[0];
            if (file) {
              void handleSelectedFile(file);
            }
          },
        },
      },
      [
        landingIconWrap,
        landingHeading,
        el('p', { className: 'dropzone-sub' }, [
          'Instant analysis of every row and column — nothing ever leaves this tab.',
        ]),
        el('div', { className: 'dropzone-actions' }, [chooseBtn, sampleBtn]),
        el('div', { className: 'dropzone-formats' }, [SUPPORTED_EXTENSIONS.join(' · ')]),
      ],
    );
    landingDropzone = dropzone;

    return el('section', { className: 'landing', attrs: { 'aria-label': 'File upload' } }, [
      el('div', { className: 'landing-hero' }, [
        el('span', { className: 'landing-eyebrow' }, [
          iconShield(13),
          'Local-only spreadsheet cleaner',
        ]),
        el('h1', { className: 'landing-title' }, ['Clean messy CSV & Excel files in seconds']),
        el('p', { className: 'landing-subtitle' }, [
          'Spot duplicate rows, mixed date formats, hidden whitespace, and empty columns visually — toggle fixes on or off, preview the exact diff, and export cleanly.',
        ]),
      ]),
      dropzone,
      el('div', { className: 'feature-pills' }, [
        el('span', { className: 'feature-pill' }, [
          el('span', { className: 'dot dot-dup', attrs: { 'aria-hidden': 'true' } }),
          'Duplicate Rows',
        ]),
        el('span', { className: 'feature-pill' }, [
          el('span', { className: 'dot dot-date', attrs: { 'aria-hidden': 'true' } }),
          'Mixed Dates',
        ]),
        el('span', { className: 'feature-pill' }, [
          el('span', { className: 'dot dot-ws', attrs: { 'aria-hidden': 'true' } }),
          'Trailing Whitespace',
        ]),
        el('span', { className: 'feature-pill' }, [
          el('span', { className: 'dot dot-empty', attrs: { 'aria-hidden': 'true' } }),
          'Empty Columns',
        ]),
      ]),
      el('p', { className: 'privacy-line' }, [
        iconShield(13),
        'Files are parsed directly in browser memory. Zero servers, zero tracking, zero uploads.',
      ]),
    ]);
  }

  // ---------------- Workspace Refs ----------------

  interface SwitchRef {
    readonly card: HTMLElement;
    readonly button: HTMLButtonElement;
    readonly countPill: HTMLElement;
    readonly subOptions: HTMLElement | null;
  }

  interface WorkspaceRefs {
    readonly warningSlot: HTMLElement;
    readonly fileNameEl: HTMLElement;
    readonly formatChipEl: HTMLElement;
    readonly fileSizeEl: HTMLElement;
    readonly sheetTabsEl: HTMLElement;
    readonly kpiRows: HTMLElement;
    readonly kpiCols: HTMLElement;
    readonly kpiIssues: HTMLElement;
    readonly kpiChanges: HTMLElement;
    readonly switches: Record<BooleanToggleKey, SwitchRef>;
    readonly dupStrategySelect: HTMLSelectElement;
    readonly dupCaseCheckbox: HTMLInputElement;
    readonly dupTrimCheckbox: HTMLInputElement;
    readonly dateTargetSelect: HTMLSelectElement;
    readonly dateAmbiguitySelect: HTMLSelectElement;
    readonly wsCollapseCheckbox: HTMLInputElement;
    readonly exportFormatBtns: Record<ExportFormat, HTMLButtonElement>;
    readonly bomRow: HTMLElement;
    readonly bomCheckbox: HTMLInputElement;
    readonly exportFilenameEl: HTMLElement;
    readonly exportRowMetaEl: HTMLElement;
    readonly downloadBtn: HTMLButtonElement;
    readonly viewModeBtns: Record<ViewMode, HTMLButtonElement>;
    readonly filterBtns: Record<IssueFilter, HTMLButtonElement>;
    readonly filterCounts: Record<IssueFilter, HTMLElement>;
    readonly searchInput: HTMLInputElement;
    readonly searchClearBtn: HTMLButtonElement;
    readonly footerStatusEl: HTMLElement;
    readonly summaryToggleBtn: HTMLButtonElement;
    readonly summaryDrawer: HTMLElement;
  }

  let ws: WorkspaceRefs | null = null;

  function buildSwitchCard(
    key: BooleanToggleKey,
    title: string,
    description: string,
    pillClass: string,
    subOptions: HTMLElement | null,
  ): SwitchRef {
    const titleId = `sw-title-${key}`;
    const descId = `sw-desc-${key}`;
    const countPill = el('span', { className: `count-pill ${pillClass}` }, ['0']);
    const button = el(
      'button',
      {
        type: 'button',
        role: 'switch',
        className: 'switch',
        attrs: {
          'aria-checked': 'true',
          'aria-labelledby': titleId,
          'aria-describedby': descId,
          'data-testid': `switch-${key}`,
        },
        on: {
          click: () => {
            const cur = store.getState().options;
            store.updateOptions(toggleBooleanOption(cur, key));
          },
        },
      },
      [el('span', { className: 'switch-thumb' })],
    );

    const children: DomChild[] = [
      el('div', { className: 'toggle-row' }, [
        el('div', { className: 'toggle-info' }, [
          el('div', { className: 'toggle-title-row' }, [
            el('span', { className: 'toggle-title', id: titleId }, [title]),
            countPill,
          ]),
          el('span', { className: 'toggle-desc', id: descId }, [description]),
        ]),
        button,
      ]),
    ];
    if (subOptions) {
      children.push(subOptions);
    }
    const card = el('div', { className: 'toggle-card' }, children);
    return { card, button, countPill, subOptions };
  }

  function buildWorkspaceView(): WorkspaceRefs {
    const warningSlot = el('div');
    const fileNameEl = el('span', { className: 'file-name' });
    const formatChipEl = el('span', { className: 'format-chip' });
    const fileSizeEl = el('span', { className: 'file-size tabular' });
    const sheetTabsEl = el('div', {
      className: 'sheet-tabs',
      role: 'tablist',
      attrs: { 'aria-label': 'Workbook sheets' },
    });

    const fileBar = el('div', { className: 'file-bar' }, [
      el('div', { className: 'file-meta' }, [fileNameEl, formatChipEl, fileSizeEl]),
      sheetTabsEl,
    ]);

    const kpiRows = el('div', {
      className: 'kpi-value tabular',
      attrs: { 'data-testid': 'kpi-rows' },
    });
    const kpiCols = el('div', {
      className: 'kpi-value tabular',
      attrs: { 'data-testid': 'kpi-cols' },
    });
    const kpiIssues = el('div', {
      className: 'kpi-value tabular',
      attrs: { 'data-testid': 'kpi-issues' },
    });
    const kpiChanges = el('div', {
      className: 'kpi-value tabular',
      attrs: { 'data-testid': 'kpi-changes' },
    });

    const kpiStrip = el(
      'section',
      { className: 'kpi-strip', attrs: { 'aria-label': 'Sheet summary metrics' } },
      [
        el('div', { className: 'kpi-card' }, [
          el('span', { className: 'kpi-label' }, ['Rows']),
          kpiRows,
          el('span', { className: 'kpi-sub' }, ['Before → after active rules']),
        ]),
        el('div', { className: 'kpi-card' }, [
          el('span', { className: 'kpi-label' }, ['Columns']),
          kpiCols,
          el('span', { className: 'kpi-sub' }, ['Empty columns dropped if enabled']),
        ]),
        el('div', { className: 'kpi-card' }, [
          el('span', { className: 'kpi-label' }, ['Issues Flagged']),
          kpiIssues,
          el('span', { className: 'kpi-sub' }, ['Duplicates, dates, spaces & empties']),
        ]),
        el('div', { className: 'kpi-card' }, [
          el('span', { className: 'kpi-label' }, ['Changes Applied']),
          kpiChanges,
          el('span', { className: 'kpi-sub' }, ['Cells edited + rows/cols dropped']),
        ]),
      ],
    );

    // Sub-option controls
    const dupStrategySelect = el(
      'select',
      {
        className: 'select-input',
        attrs: { 'aria-label': 'Duplicate keep strategy' },
        on: {
          change: () => {
            store.updateOptions({
              duplicateStrategy: dupStrategySelect.value as DuplicateStrategy,
            });
          },
        },
      },
      [
        el('option', { value: 'first' }, ['Keep first']),
        el('option', { value: 'last' }, ['Keep last']),
      ],
    );

    const dupCaseCheckbox = el('input', {
      type: 'checkbox',
      on: {
        change: () => {
          store.updateOptions({ duplicateCaseInsensitive: dupCaseCheckbox.checked });
        },
      },
    });

    const dupTrimCheckbox = el('input', {
      type: 'checkbox',
      on: {
        change: () => {
          store.updateOptions({ duplicateTrimBeforeMatch: dupTrimCheckbox.checked });
        },
      },
    });

    const dupSub = el('div', { className: 'sub-options' }, [
      el('div', { className: 'sub-field' }, [
        el('span', { className: 'sub-label' }, ['Strategy']),
        dupStrategySelect,
      ]),
      el('label', { className: 'checkbox-label' }, [dupCaseCheckbox, 'Ignore letter case']),
      el('label', { className: 'checkbox-label' }, [
        dupTrimCheckbox,
        'Trim spaces before matching',
      ]),
    ]);

    const dateTargetSelect = el(
      'select',
      {
        className: 'select-input',
        attrs: { 'aria-label': 'Target date format' },
        on: {
          change: () => {
            store.updateOptions({ dateTarget: dateTargetSelect.value as DateFormatTarget });
          },
        },
      },
      [
        el('option', { value: 'iso' }, ['ISO (YYYY-MM-DD)']),
        el('option', { value: 'us' }, ['US (MM/DD/YYYY)']),
        el('option', { value: 'eu' }, ['EU (DD/MM/YYYY)']),
        el('option', { value: 'dmy-short' }, ['Short (D MMM YYYY)']),
      ],
    );

    const dateAmbiguitySelect = el(
      'select',
      {
        className: 'select-input',
        attrs: { 'aria-label': 'Ambiguous date order' },
        on: {
          change: () => {
            store.updateOptions({
              dateAmbiguity: dateAmbiguitySelect.value as DateAmbiguityOrder,
            });
          },
        },
      },
      [
        el('option', { value: 'auto' }, ['Auto-detect']),
        el('option', { value: 'mdy' }, ['Month / Day']),
        el('option', { value: 'dmy' }, ['Day / Month']),
      ],
    );

    const dateSub = el('div', { className: 'sub-options' }, [
      el('div', { className: 'sub-field' }, [
        el('span', { className: 'sub-label' }, ['Target format']),
        dateTargetSelect,
      ]),
      el('div', { className: 'sub-field' }, [
        el('span', { className: 'sub-label' }, ['Day/month']),
        dateAmbiguitySelect,
      ]),
    ]);

    const wsCollapseCheckbox = el('input', {
      type: 'checkbox',
      on: {
        change: () => {
          store.updateOptions({ collapseInternalWhitespace: wsCollapseCheckbox.checked });
        },
      },
    });

    const wsSub = el('div', { className: 'sub-options' }, [
      el('label', { className: 'checkbox-label' }, [
        wsCollapseCheckbox,
        'Collapse repeated internal spaces',
      ]),
    ]);

    const switches: Record<BooleanToggleKey, SwitchRef> = {
      removeDuplicates: buildSwitchCard(
        'removeDuplicates',
        'Remove duplicates',
        'Drop repeated identical rows.',
        'count-pill-dup',
        dupSub,
      ),
      normalizeDates: buildSwitchCard(
        'normalizeDates',
        'Normalize dates',
        'Unify mixed date formats.',
        'count-pill-date',
        dateSub,
      ),
      trimWhitespace: buildSwitchCard(
        'trimWhitespace',
        'Trim whitespace',
        'Strip edge spaces, NBSP & ZWSP.',
        'count-pill-ws',
        wsSub,
      ),
      dropEmptyColumns: buildSwitchCard(
        'dropEmptyColumns',
        'Drop empty columns',
        'Remove columns with no values.',
        'count-pill-empty',
        null,
      ),
      dropEmptyRows: buildSwitchCard(
        'dropEmptyRows',
        'Drop empty rows',
        'Remove completely blank rows.',
        'count-pill-empty',
        null,
      ),
      neutralizeFormulas: buildSwitchCard(
        'neutralizeFormulas',
        'Neutralize formulas',
        'Prefix risky =, +, -, @ cells.',
        'count-pill-fx',
        null,
      ),
    };

    const rulesPanel = el(
      'section',
      { className: 'panel', attrs: { 'aria-label': 'Cleaning rules' } },
      [
        el('div', { className: 'panel-header' }, [
          el('h2', { className: 'panel-title' }, ['Cleaning Rules']),
          el('div', { className: 'quick-actions' }, [
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-sm btn-ghost',
                attrs: { 'data-testid': 'reset-toggles-btn' },
                on: { click: () => store.resetOptions() },
              },
              [iconRotateCcw(12), 'Reset'],
            ),
            el(
              'button',
              {
                type: 'button',
                className: 'btn btn-sm',
                attrs: { 'data-testid': 'clean-all-btn' },
                on: { click: () => store.cleanAll() },
              },
              [iconSparkles(12), 'Clean All'],
            ),
          ]),
        ]),
        el('div', { className: 'toggle-list' }, [
          switches.removeDuplicates.card,
          switches.normalizeDates.card,
          switches.trimWhitespace.card,
          switches.dropEmptyColumns.card,
          switches.dropEmptyRows.card,
          switches.neutralizeFormulas.card,
        ]),
      ],
    );

    // Export panel
    const exportFormatBtns = {} as Record<ExportFormat, HTMLButtonElement>;
    const formatButtons: HTMLButtonElement[] = [];
    (['csv', 'xlsx', 'tsv'] as const).forEach((fmt) => {
      const btn = el(
        'button',
        {
          type: 'button',
          className: 'segmented-btn',
          attrs: { 'data-testid': `export-format-${fmt}` },
          on: { click: () => store.updateExportOptions({ format: fmt }) },
        },
        [FORMAT_LABELS[fmt]],
      );
      exportFormatBtns[fmt] = btn;
      formatButtons.push(btn);
    });

    const bomCheckbox = el('input', {
      type: 'checkbox',
      attrs: { 'data-testid': 'export-bom' },
      on: {
        change: () => {
          store.updateExportOptions({ includeBom: bomCheckbox.checked });
        },
      },
    });
    const bomRow = el('label', { className: 'checkbox-label' }, [
      bomCheckbox,
      'Include UTF-8 BOM (best for Excel)',
    ]);

    const exportFilenameEl = el('span', { className: 'export-filename' });
    const exportRowMetaEl = el('span', { className: 'tabular' });

    const downloadBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-primary btn-block',
        attrs: { 'data-testid': 'download-btn' },
        on: { click: handleDownload },
      },
      [iconDownload(15), 'Download Cleaned File'],
    );

    const copyBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-sm',
        attrs: { 'data-testid': 'copy-csv-btn' },
        on: { click: () => void handleCopyCsv() },
      },
      [iconCopy(13), 'Copy CSV'],
    );

    const reportBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-sm',
        attrs: { 'data-testid': 'report-json-btn' },
        on: { click: handleDownloadReport },
      },
      [iconFileJson(13), 'Report JSON'],
    );

    const exportPanel = el(
      'section',
      { className: 'panel', attrs: { 'aria-label': 'Export cleaned data' } },
      [
        el('div', { className: 'panel-header' }, [
          el('h2', { className: 'panel-title' }, ['Export']),
        ]),
        el(
          'div',
          { className: 'segmented', role: 'group', attrs: { 'aria-label': 'Export format' } },
          formatButtons,
        ),
        bomRow,
        el('div', { className: 'export-meta' }, [exportFilenameEl, exportRowMetaEl]),
        downloadBtn,
        el('div', { className: 'export-secondary-row' }, [copyBtn, reportBtn]),
      ],
    );

    const rail = el('aside', { className: 'control-rail' }, [rulesPanel, exportPanel]);

    // Preview toolbar
    const viewModeBtns = {} as Record<ViewMode, HTMLButtonElement>;
    const viewModeNodes: HTMLButtonElement[] = [];
    for (const item of VIEW_MODE_ITEMS) {
      const btn = el(
        'button',
        {
          type: 'button',
          className: 'segmented-btn',
          attrs: { 'data-testid': `view-mode-${item.id}` },
          on: { click: () => store.setViewMode(item.id) },
        },
        [item.label],
      );
      viewModeBtns[item.id] = btn;
      viewModeNodes.push(btn);
    }

    const searchClearBtn = el(
      'button',
      {
        type: 'button',
        className: 'search-clear',
        attrs: { 'aria-label': 'Clear search' },
        on: {
          click: () => {
            searchInput.value = '';
            store.setSearchQuery('');
            searchInput.focus();
          },
        },
      },
      [iconX(12)],
    );

    const searchInput = el('input', {
      type: 'search',
      className: 'search-input',
      placeholder: 'Search cells…',
      attrs: { 'data-testid': 'search-input', 'aria-label': 'Search spreadsheet cells' },
      on: {
        input: () => {
          store.setSearchQuery(searchInput.value);
        },
      },
    });

    const filterBtns = {} as Record<IssueFilter, HTMLButtonElement>;
    const filterCounts = {} as Record<IssueFilter, HTMLElement>;
    const filterNodes: HTMLButtonElement[] = [];
    for (const item of FILTER_ITEMS) {
      const countEl = el('span', { className: 'filter-pill-count' }, ['0']);
      const btn = el(
        'button',
        {
          type: 'button',
          className: 'filter-pill',
          attrs: { 'data-testid': `filter-${item.id}` },
          on: {
            click: () => {
              if (store.getState().viewMode !== 'inspect' && item.id !== 'all') {
                store.setViewMode('inspect');
              }
              store.setFilter(item.id);
            },
          },
        },
        [item.label, countEl],
      );
      filterBtns[item.id] = btn;
      filterCounts[item.id] = countEl;
      filterNodes.push(btn);
    }

    const previewToolbar = el('div', { className: 'preview-toolbar' }, [
      el('div', { className: 'preview-toolbar-top' }, [
        el(
          'div',
          { className: 'segmented', role: 'group', attrs: { 'aria-label': 'Preview mode' } },
          viewModeNodes,
        ),
        el('div', { className: 'search-wrap' }, [
          el('span', { className: 'search-icon' }, [iconSearch(14)]),
          searchInput,
          searchClearBtn,
        ]),
      ]),
      el(
        'div',
        {
          className: 'filter-bar',
          role: 'group',
          attrs: { 'aria-label': 'Filter rows by issue' },
        },
        filterNodes,
      ),
    ]);

    grid = new VirtualGrid();

    const footerStatusEl = el('span', { className: 'tabular' });
    const summaryToggleBtn = el(
      'button',
      {
        type: 'button',
        className: 'btn btn-sm btn-ghost',
        attrs: { 'data-testid': 'summary-toggle', 'aria-expanded': 'false' },
        on: { click: () => store.toggleSummary() },
      },
      ['Change Summary', iconChevron(13)],
    );

    const summaryDrawer = el('div', { className: 'summary-drawer' });
    summaryDrawer.style.display = 'none';

    const previewFooter = el('div', { className: 'preview-footer' }, [
      el('div', { className: 'preview-footer-bar' }, [footerStatusEl, summaryToggleBtn]),
      summaryDrawer,
    ]);

    const previewPane = el(
      'section',
      { className: 'preview-pane', attrs: { 'aria-label': 'Spreadsheet preview' } },
      [previewToolbar, grid.element, previewFooter],
    );

    const workspaceLayout = el('div', { className: 'workspace-grid' }, [rail, previewPane]);

    viewSlot.replaceChildren(warningSlot, fileBar, kpiStrip, workspaceLayout);

    return {
      warningSlot,
      fileNameEl,
      formatChipEl,
      fileSizeEl,
      sheetTabsEl,
      kpiRows,
      kpiCols,
      kpiIssues,
      kpiChanges,
      switches,
      dupStrategySelect,
      dupCaseCheckbox,
      dupTrimCheckbox,
      dateTargetSelect,
      dateAmbiguitySelect,
      wsCollapseCheckbox,
      exportFormatBtns,
      bomRow,
      bomCheckbox,
      exportFilenameEl,
      exportRowMetaEl,
      downloadBtn,
      viewModeBtns,
      filterBtns,
      filterCounts,
      searchInput,
      searchClearBtn,
      footerStatusEl,
      summaryToggleBtn,
      summaryDrawer,
    };
  }

  function setCountPill(node: HTMLElement, count: number, activeClass: string): void {
    node.textContent = fmtNum(count);
    node.className = count > 0 ? `count-pill ${activeClass}` : 'count-pill count-pill-zero';
  }

  function renderErrorBanner(state: AppState): void {
    if (!state.error) {
      errorBannerSlot.replaceChildren();
      return;
    }
    errorBannerSlot.replaceChildren(
      el(
        'div',
        {
          className: 'banner banner-error',
          role: 'alert',
          attrs: { 'data-testid': 'error-banner' },
        },
        [
          el('div', { className: 'banner-content' }, [
            el('span', { className: 'banner-icon' }, [iconAlert(16)]),
            el('span', {}, [state.error]),
          ]),
          el(
            'button',
            {
              type: 'button',
              className: 'banner-dismiss',
              attrs: { 'aria-label': 'Dismiss error' },
              on: { click: () => store.setError(null) },
            },
            [iconX(15)],
          ),
        ],
      ),
    );
  }

  function renderHeaderAndToast(state: AppState): void {
    const isDark = state.theme === 'dark';
    themeBtn.replaceChildren(isDark ? iconSun(16) : iconMoon(16));
    themeBtn.setAttribute(
      'aria-label',
      isDark ? 'Switch to light mode' : 'Switch to dark mode',
    );
    themeBtn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    newFileBtn.style.display = state.workbook ? '' : 'none';

    if (state.toast) {
      toastEl.replaceChildren(iconCheck(15), el('span', {}, [state.toast]));
      toastEl.style.display = 'inline-flex';
    } else {
      toastEl.style.display = 'none';
    }
  }

  function updateWorkspace(state: AppState): void {
    const wb = state.workbook;
    const sheet = state.activeSheet;
    const analysis = state.analysis;
    const cleaned = state.cleaned;
    if (!wb || !sheet || !analysis || !cleaned || !ws || !grid) return;

    // File bar & warnings (update when workbook or active sheet changes)
    if (lastWorkspaceWorkbook !== wb) {
      lastWorkspaceWorkbook = wb;
      ws.fileNameEl.textContent = wb.fileName;
      ws.fileNameEl.title = wb.fileName;
      ws.formatChipEl.textContent = wb.format;
      ws.fileSizeEl.textContent = formatBytes(wb.fileSizeBytes);

      if (wb.warnings.length > 0) {
        ws.warningSlot.replaceChildren(
          el('div', { className: 'banner banner-warn', role: 'status' }, [
            el('div', { className: 'banner-content' }, [
              el('span', { className: 'banner-icon' }, [iconAlert(16)]),
              el('span', {}, [wb.warnings.join(' ')]),
            ]),
          ]),
        );
      } else {
        ws.warningSlot.replaceChildren();
      }

      if (wb.sheets.length > 1) {
        ws.sheetTabsEl.style.display = '';
        ws.sheetTabsEl.replaceChildren(
          ...wb.sheets.map((s, idx) =>
            el(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: `sheet-tab${idx === wb.activeSheetIndex ? ' is-active' : ''}`,
                attrs: {
                  'aria-selected': String(idx === wb.activeSheetIndex),
                  'data-testid': `sheet-tab-${idx}`,
                },
                on: { click: () => store.setActiveSheet(idx) },
              },
              [s.name],
            ),
          ),
        );
      } else {
        ws.sheetTabsEl.style.display = 'none';
        ws.sheetTabsEl.replaceChildren();
      }
    }

    // KPI strip
    const { stats } = cleaned;
    const { summary } = analysis;
    const rowDiff = stats.rowsAfter - stats.rowsBefore;
    if (rowDiff < 0) {
      ws.kpiRows.replaceChildren(
        `${fmtNum(stats.rowsBefore)} → ${fmtNum(stats.rowsAfter)}`,
        el('span', { className: 'kpi-delta' }, [`(${fmtNum(rowDiff)})`]),
      );
    } else {
      ws.kpiRows.replaceChildren(`${fmtNum(stats.rowsBefore)} → ${fmtNum(stats.rowsAfter)}`);
    }

    const colDiff = stats.colsAfter - stats.colsBefore;
    if (colDiff < 0) {
      ws.kpiCols.replaceChildren(
        `${fmtNum(stats.colsBefore)} → ${fmtNum(stats.colsAfter)}`,
        el('span', { className: 'kpi-delta' }, [`(${fmtNum(colDiff)})`]),
      );
    } else {
      ws.kpiCols.replaceChildren(`${fmtNum(stats.colsBefore)} → ${fmtNum(stats.colsAfter)}`);
    }

    ws.kpiIssues.replaceChildren(
      fmtNum(summary.totalIssueCount),
      summary.totalIssueCount > 0
        ? el('span', { className: 'kpi-delta kpi-delta-warn' }, ['found'])
        : el('span', { className: 'kpi-delta' }, ['clean']),
    );

    ws.kpiChanges.replaceChildren(fmtNum(stats.totalChanges));

    // Toggle switches & sub-options
    const { options } = state;
    const pillSpecs: Record<BooleanToggleKey, { count: number; cls: string }> = {
      removeDuplicates: { count: summary.duplicateRemovedCount, cls: 'count-pill-dup' },
      normalizeDates: { count: summary.dateCellsToNormalize, cls: 'count-pill-date' },
      trimWhitespace: { count: summary.whitespaceCellCount, cls: 'count-pill-ws' },
      dropEmptyColumns: { count: summary.emptyColumnCount, cls: 'count-pill-empty' },
      dropEmptyRows: { count: summary.emptyRowCount, cls: 'count-pill-empty' },
      neutralizeFormulas: { count: summary.formulaRiskCellCount, cls: 'count-pill-fx' },
    };

    (Object.keys(ws.switches) as BooleanToggleKey[]).forEach((key) => {
      if (!ws) return;
      const ref = ws.switches[key];
      const on = options[key];
      ref.card.classList.toggle('is-on', on);
      ref.button.setAttribute('aria-checked', String(on));
      setCountPill(ref.countPill, pillSpecs[key].count, pillSpecs[key].cls);
      if (ref.subOptions) {
        ref.subOptions.style.display = on ? '' : 'none';
      }
    });

    if (ws.dupStrategySelect.value !== options.duplicateStrategy) {
      ws.dupStrategySelect.value = options.duplicateStrategy;
    }
    ws.dupCaseCheckbox.checked = options.duplicateCaseInsensitive;
    ws.dupTrimCheckbox.checked = options.duplicateTrimBeforeMatch;
    if (ws.dateTargetSelect.value !== options.dateTarget) {
      ws.dateTargetSelect.value = options.dateTarget;
    }
    if (ws.dateAmbiguitySelect.value !== options.dateAmbiguity) {
      ws.dateAmbiguitySelect.value = options.dateAmbiguity;
    }
    ws.wsCollapseCheckbox.checked = options.collapseInternalWhitespace;

    // Export panel
    (['csv', 'xlsx', 'tsv'] as const).forEach((fmt) => {
      if (!ws) return;
      const active = state.exportOptions.format === fmt;
      ws.exportFormatBtns[fmt].classList.toggle('is-active', active);
      ws.exportFormatBtns[fmt].setAttribute('aria-pressed', String(active));
    });
    ws.bomRow.style.display = state.exportOptions.format === 'csv' ? '' : 'none';
    ws.bomCheckbox.checked = state.exportOptions.includeBom;

    const outName = buildCleanedFileName(wb.fileName, state.exportOptions.format);
    ws.exportFilenameEl.textContent = outName;
    ws.exportFilenameEl.title = outName;
    ws.exportRowMetaEl.textContent = `${fmtNum(stats.rowsAfter)} rows`;
    ws.downloadBtn.replaceChildren(
      iconDownload(15),
      `Download ${FORMAT_LABELS[state.exportOptions.format]} (${fmtNum(stats.rowsAfter)} rows)`,
    );

    // View mode buttons
    for (const item of VIEW_MODE_ITEMS) {
      const active = state.viewMode === item.id;
      ws.viewModeBtns[item.id].classList.toggle('is-active', active);
      ws.viewModeBtns[item.id].setAttribute('aria-pressed', String(active));
    }

    // Sync search input value without disrupting focus while typing
    if (ws.searchInput.value !== state.searchQuery) {
      ws.searchInput.value = state.searchQuery;
    }
    ws.searchClearBtn.style.display = state.searchQuery.length > 0 ? 'inline-flex' : 'none';

    // Filter pills counts
    let flaggedRows = 0;
    let dupRows = 0;
    let dateRows = 0;
    let wsRows = 0;
    let fxRows = 0;
    for (let i = 0; i < analysis.rows.length; i += 1) {
      const r = analysis.rows[i];
      if (!r) continue;
      if (r.hasAnyIssue) flaggedRows += 1;
      if (r.isDuplicate) dupRows += 1;
      if (r.hasDateMismatch || r.hasUnparseableDate) dateRows += 1;
      if (r.hasWhitespaceIssue) wsRows += 1;
      if (r.hasFormulaRisk) fxRows += 1;
    }

    const filterCountMap: Record<IssueFilter, number> = {
      all: sheet.rows.length,
      issues: flaggedRows,
      duplicates: dupRows,
      dates: dateRows,
      whitespace: wsRows,
      'empty-cols': analysis.emptyColumnIndices.length,
      formulas: fxRows,
    };

    for (const item of FILTER_ITEMS) {
      const active = state.filter === item.id;
      ws.filterBtns[item.id].classList.toggle('is-active', active);
      ws.filterBtns[item.id].setAttribute('aria-pressed', String(active));
      ws.filterCounts[item.id].textContent = fmtNum(filterCountMap[item.id]);
    }

    // Update virtualized grid
    const resetScroll = state.scrollResetToken !== lastScrollResetToken;
    lastScrollResetToken = state.scrollResetToken;
    const gridStats = grid.update({
      sheet,
      analysis,
      cleaned,
      viewMode: state.viewMode,
      filter: state.filter,
      searchQuery: state.searchQuery,
      options: state.options,
      resetScroll,
    });

    // Footer & change summary
    ws.footerStatusEl.textContent = `Showing ${fmtNum(gridStats.shown)} of ${fmtNum(gridStats.total)} rows · ${summary.analysisMs.toFixed(1)} ms`;
    ws.summaryToggleBtn.setAttribute('aria-expanded', String(state.summaryOpen));
    ws.summaryToggleBtn.replaceChildren('Change Summary', iconChevron(13, state.summaryOpen));

    if (state.summaryOpen) {
      ws.summaryDrawer.style.display = 'flex';
      const chips: DomChild[] = [
        el('span', { className: 'summary-chip tabular' }, [
          `Duplicates dropped: ${fmtNum(stats.duplicatesRemoved)}`,
        ]),
        el('span', { className: 'summary-chip tabular' }, [
          `Empty rows dropped: ${fmtNum(stats.emptyRowsRemoved)}`,
        ]),
        el('span', { className: 'summary-chip tabular' }, [
          `Empty cols dropped: ${fmtNum(stats.emptyColsRemoved)}`,
        ]),
        el('span', { className: 'summary-chip tabular' }, [
          `Dates normalized: ${fmtNum(stats.datesNormalized)}`,
        ]),
        el('span', { className: 'summary-chip tabular' }, [
          `Cells trimmed: ${fmtNum(stats.cellsTrimmed)}`,
        ]),
        el('span', { className: 'summary-chip tabular' }, [
          `Formulas neutralized: ${fmtNum(stats.formulasNeutralized)}`,
        ]),
      ];

      const sampleItems: DomChild[] =
        cleaned.sampleChanges.length > 0
          ? cleaned.sampleChanges.slice(0, 20).map((diff) => {
              const colName = sheet.headers[diff.colIndex] ?? `Col ${diff.colIndex + 1}`;
              return el('li', { className: 'sample-item' }, [
                `Row ${diff.rowIndex + 2} · ${colName}: ${JSON.stringify(diff.before)} → ${JSON.stringify(diff.after)}`,
              ]);
            })
          : [
              el('li', { className: 'sample-item' }, [
                'No cell-level modifications under the current toggle selection.',
              ]),
            ];

      ws.summaryDrawer.replaceChildren(
        el('div', { className: 'summary-stats-row' }, chips),
        el('ul', { className: 'sample-list' }, sampleItems),
      );
    } else {
      ws.summaryDrawer.style.display = 'none';
    }
  }

  function render(state: AppState): void {
    renderHeaderAndToast(state);
    renderErrorBanner(state);

    const desiredView: 'landing' | 'workspace' = state.workbook ? 'workspace' : 'landing';

    if (desiredView !== lastRenderedView) {
      if (grid) {
        grid.destroy();
        grid = null;
      }
      ws = null;
      lastWorkspaceWorkbook = null;
      lastRenderedView = desiredView;

      if (desiredView === 'landing') {
        viewSlot.replaceChildren(buildLandingView());
      } else {
        ws = buildWorkspaceView();
      }
    }

    if (desiredView === 'landing') {
      if (landingDropzone && landingIconWrap && landingHeading) {
        landingDropzone.classList.toggle('is-loading', state.loading);
        if (state.loading) {
          landingIconWrap.replaceChildren(el('span', { className: 'spinner' }));
          landingHeading.textContent = 'Parsing spreadsheet locally…';
        } else {
          landingIconWrap.replaceChildren(iconUpload(24));
          landingHeading.textContent = 'Drop your spreadsheet here';
        }
      }
    } else {
      updateWorkspace(state);
    }
  }

  const unsubscribe = store.subscribe(render);
  render(store.getState());

  return () => {
    unsubscribe();
    if (grid) {
      grid.destroy();
      grid = null;
    }
    store.dispose();
  };
}
