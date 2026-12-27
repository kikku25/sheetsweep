import {
  type CleanOptions,
  type CleanedResult,
  type DateCellFlag,
  type IssueFilter,
  type ParsedSheet,
  type SheetAnalysis,
  type ViewMode,
  type WhitespaceCellFlag,
  cellKey,
} from '../core/types';
import { type DomChild, el } from './dom';

export const ROW_HEIGHT = 42;
export const OVERSCAN = 10;

const NBSP_RE = /\u00A0/;
const ZWSP_RE = /[\u200B-\u200D\uFEFF]/;
const LEADING_SPACES_RE = /^[ \t]+/;
const TRAILING_SPACES_RE = /[ \t]+$/;

export interface VirtualGridRenderParams {
  readonly sheet: ParsedSheet;
  readonly analysis: SheetAnalysis;
  readonly cleaned: CleanedResult;
  readonly viewMode: ViewMode;
  readonly filter: IssueFilter;
  readonly searchQuery: string;
  readonly options: CleanOptions;
  readonly resetScroll?: boolean;
}

export interface VirtualGridStats {
  readonly shown: number;
  readonly total: number;
}

interface ColumnSpec {
  readonly colIndex: number;
  readonly letter: string;
  readonly name: string;
  readonly headerPresent: boolean;
  readonly width: number;
  readonly isEmpty: boolean;
  readonly isDropped: boolean;
  readonly isMixedDates: boolean;
}

function columnLetter(index: number): string {
  let n = index;
  let result = '';
  do {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return result;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function renderDots(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    out += ch === '\t' ? '→' : '·';
  }
  return out;
}

function renderWhitespaceNodes(raw: string, flag: WhitespaceCellFlag): DomChild[] {
  const nodes: DomChild[] = [];
  const leadMatch = LEADING_SPACES_RE.exec(raw);
  const leadLen = leadMatch ? leadMatch[0].length : 0;
  const trailMatch = TRAILING_SPACES_RE.exec(raw);
  const trailLen = leadLen === raw.length ? 0 : trailMatch ? trailMatch[0].length : 0;

  if (leadLen > 0) {
    nodes.push(
      el('span', { className: 'ws-dots', title: `${leadLen} leading space(s)` }, [
        renderDots(raw.slice(0, leadLen)),
      ]),
    );
  }

  const midEnd = Math.max(leadLen, raw.length - trailLen);
  const middle = raw.slice(leadLen, midEnd);
  if (middle.length > 0) {
    // Replace NBSP and ZWSP inline with visible mono chips
    const parts = middle.split(/(\u00A0|[\u200B-\u200D\uFEFF])/);
    for (const part of parts) {
      if (part === '') continue;
      if (part === '\u00A0') {
        nodes.push(
          el('span', { className: 'chip chip-ws', title: 'Non-breaking space (U+00A0)' }, [
            'NBSP',
          ]),
        );
      } else if (/^[\u200B-\u200D\uFEFF]$/.test(part)) {
        nodes.push(
          el('span', { className: 'chip chip-ws', title: 'Zero-width invisible character' }, [
            'ZWSP',
          ]),
        );
      } else {
        nodes.push(el('span', { className: 'cell-text' }, [part]));
      }
    }
  }

  if (trailLen > 0) {
    nodes.push(
      el('span', { className: 'ws-dots', title: `${trailLen} trailing space(s)` }, [
        renderDots(raw.slice(raw.length - trailLen)),
      ]),
    );
  }

  if (flag.kinds.includes('internal-multi')) {
    nodes.push(
      el('span', { className: 'chip chip-ws', title: 'Multiple consecutive internal spaces' }, [
        '2+sp',
      ]),
    );
  }

  if (nodes.length === 0) {
    if (NBSP_RE.test(raw)) {
      nodes.push(el('span', { className: 'chip chip-ws' }, ['NBSP']));
    }
    if (ZWSP_RE.test(raw)) {
      nodes.push(el('span', { className: 'chip chip-ws' }, ['ZWSP']));
    }
  }

  return nodes;
}

function renderDateNodes(raw: string, flag: DateCellFlag, normalizeDates: boolean): DomChild[] {
  const displayTarget = flag.formatted;
  if (raw === displayTarget) {
    return [el('span', { className: 'cell-text' }, [raw])];
  }
  if (normalizeDates) {
    return [
      el('span', { className: 'cell-old', title: `Original: ${raw}` }, [raw]),
      el('span', { className: 'cell-arrow', attrs: { 'aria-hidden': 'true' } }, ['→']),
      el(
        'span',
        {
          className: 'chip chip-date-ok',
          title: `Normalized to ${displayTarget}${flag.ambiguous ? ' (ambiguous day/month)' : ''}`,
        },
        [displayTarget],
      ),
    ];
  }
  return [
    el('span', { className: 'cell-text' }, [raw]),
    el(
      'span',
      {
        className: 'chip chip-date',
        title: `Mixed format (${flag.family}); enable Normalize Dates to convert to ${displayTarget}`,
      },
      [`→ ${displayTarget}`],
    ),
  ];
}

export class VirtualGrid {
  public readonly element: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly inner: HTMLElement;
  private readonly headerRow: HTMLElement;
  private readonly bodyWrap: HTMLElement;
  private readonly topSpacer: HTMLElement;
  private readonly windowEl: HTMLElement;
  private readonly bottomSpacer: HTMLElement;
  private readonly emptyState: HTMLElement;

  private params: VirtualGridRenderParams | null = null;
  private cols: ColumnSpec[] = [];
  private gutterWidth = 64;
  private totalWidth = 0;
  private rowIndices: number[] = [];
  private totalRowCount = 0;
  private renderedStart = -1;
  private renderedEnd = -1;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private readonly onScroll = (): void => {
    this.scheduleRenderWindow();
  };

  private readonly onWindowResize = (): void => {
    this.renderedStart = -1;
    this.renderedEnd = -1;
    this.scheduleRenderWindow();
  };

  constructor() {
    this.headerRow = el('div', { className: 'grid-header', role: 'row' });
    this.topSpacer = el('div', { className: 'grid-spacer', attrs: { 'aria-hidden': 'true' } });
    this.windowEl = el('div', { className: 'grid-window' });
    this.bottomSpacer = el('div', {
      className: 'grid-spacer',
      attrs: { 'aria-hidden': 'true' },
    });
    this.bodyWrap = el('div', { className: 'grid-body', role: 'rowgroup' }, [
      this.topSpacer,
      this.windowEl,
      this.bottomSpacer,
    ]);
    this.inner = el('div', { className: 'grid-inner' }, [this.headerRow, this.bodyWrap]);
    this.emptyState = el('div', { className: 'grid-empty-state', role: 'status' });
    this.scroller = el(
      'div',
      {
        className: 'grid-scroller',
        role: 'grid',
        tabIndex: 0,
        attrs: { 'aria-label': 'Spreadsheet preview', 'data-testid': 'virtual-grid' },
        on: { scroll: this.onScroll },
      },
      [this.inner, this.emptyState],
    );
    this.element = this.scroller;

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.renderedStart = -1;
        this.renderedEnd = -1;
        this.scheduleRenderWindow();
      });
      this.resizeObserver.observe(this.scroller);
    } else {
      window.addEventListener('resize', this.onWindowResize);
    }
  }

  public update(params: VirtualGridRenderParams): VirtualGridStats {
    this.params = params;
    this.gutterWidth = params.viewMode === 'inspect' ? 104 : 64;
    this.cols = this.computeColumns(params);
    this.totalWidth = this.gutterWidth + this.cols.reduce((sum, c) => sum + c.width, 0);

    const { indices, total } = this.computeRowIndices(params);
    this.rowIndices = indices;
    this.totalRowCount = total;

    this.inner.style.width = `${this.totalWidth}px`;
    this.scroller.setAttribute('aria-rowcount', String(this.rowIndices.length + 1));
    this.scroller.setAttribute('aria-colcount', String(this.cols.length + 1));

    this.renderHeader(params);

    if (params.resetScroll) {
      this.scroller.scrollTop = 0;
      this.scroller.scrollLeft = 0;
    }

    const noCols = this.cols.length === 0;
    const noRows = this.rowIndices.length === 0;

    if (noCols || noRows) {
      this.bodyWrap.style.display = 'none';
      this.emptyState.style.display = 'flex';
      this.emptyState.replaceChildren(
        el('strong', {}, [
          noCols
            ? params.filter === 'empty-cols'
              ? 'No empty columns detected in this sheet.'
              : 'All columns are currently dropped.'
            : params.searchQuery.trim().length > 0
              ? 'No rows match your search.'
              : 'No rows match the selected filter.',
        ]),
        el('span', {}, [
          noCols && params.filter === 'empty-cols'
            ? 'Switch back to All to inspect the full spreadsheet.'
            : 'Try clearing the search query or choosing a different filter pill.',
        ]),
      );
      this.renderedStart = 0;
      this.renderedEnd = 0;
    } else {
      this.bodyWrap.style.display = '';
      this.emptyState.style.display = 'none';
      this.renderedStart = -1;
      this.renderedEnd = -1;
      this.renderWindow();
    }

    return { shown: this.rowIndices.length, total: this.totalRowCount };
  }

  public getStats(): VirtualGridStats {
    return { shown: this.rowIndices.length, total: this.totalRowCount };
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    window.removeEventListener('resize', this.onWindowResize);
  }

  private computeColumns(params: VirtualGridRenderParams): ColumnSpec[] {
    const { sheet, analysis, cleaned, viewMode, filter, options } = params;
    const sampleRows = viewMode === 'cleaned' ? cleaned.rows : sheet.rows;
    const sampleLimit = Math.min(sampleRows.length, 60);

    const buildWidth = (
      name: string,
      colPos: number,
      isInspect: boolean,
      isMixedDates: boolean,
    ): number => {
      let maxChars = Math.max(name.length + 2, 10);
      for (let r = 0; r < sampleLimit; r += 1) {
        const val = sampleRows[r]?.[colPos] ?? '';
        if (val.length > maxChars) maxChars = val.length;
      }
      const extra = isInspect ? (isMixedDates ? 96 : 34) : 16;
      const minW = isInspect ? (isMixedDates ? 218 : 148) : 124;
      const maxW = isInspect ? (isMixedDates ? 320 : 290) : 260;
      return clamp(maxChars * 7.4 + extra, minW, maxW);
    };

    if (viewMode === 'cleaned') {
      return cleaned.keptColIndices.map((origIdx, pos) => {
        const name = cleaned.headers[pos] ?? '';
        const colAnalysis = analysis.columns[origIdx];
        return {
          colIndex: pos,
          letter: colAnalysis ? colAnalysis.letter : columnLetter(origIdx),
          name,
          headerPresent: cleaned.headerPresent[pos] ?? name.length > 0,
          width: buildWidth(name, pos, false, false),
          isEmpty: false,
          isDropped: false,
          isMixedDates: false,
        };
      });
    }

    const sourceCount = Math.max(sheet.headers.length, analysis.columns.length);
    const specs: ColumnSpec[] = [];
    for (let i = 0; i < sourceCount; i += 1) {
      const col = analysis.columns[i];
      const isEmpty = col ? col.isEmpty : false;
      if (viewMode === 'inspect' && filter === 'empty-cols' && !isEmpty) {
        continue;
      }
      const name = sheet.headers[i] ?? col?.name ?? '';
      const isMixedDates = viewMode === 'inspect' && Boolean(col?.dateReport.isMixed);
      specs.push({
        colIndex: i,
        letter: col ? col.letter : columnLetter(i),
        name,
        headerPresent: sheet.headerPresent[i] ?? col?.headerPresent ?? name.length > 0,
        width: buildWidth(name, i, viewMode === 'inspect', isMixedDates),
        isEmpty,
        isDropped: viewMode === 'inspect' && isEmpty && options.dropEmptyColumns,
        isMixedDates,
      });
    }
    return specs;
  }

  private computeRowIndices(params: VirtualGridRenderParams): {
    indices: number[];
    total: number;
  } {
    const { sheet, analysis, cleaned, viewMode, filter, searchQuery } = params;
    const query = searchQuery.trim().toLowerCase();

    if (viewMode === 'cleaned') {
      const total = cleaned.rows.length;
      if (query.length === 0) {
        return { indices: Array.from({ length: total }, (_, i) => i), total };
      }
      const indices: number[] = [];
      for (let i = 0; i < total; i += 1) {
        const row = cleaned.rows[i];
        if (!row) continue;
        if (rowMatchesQuery(row, query)) {
          indices.push(i);
        }
      }
      return { indices, total };
    }

    const total = sheet.rows.length;
    const indices: number[] = [];
    for (let i = 0; i < total; i += 1) {
      if (viewMode === 'inspect' && filter !== 'all' && filter !== 'empty-cols') {
        const rowInfo = analysis.rows[i];
        if (!rowInfo) continue;
        if (filter === 'issues' && !rowInfo.hasAnyIssue) continue;
        if (filter === 'duplicates' && !rowInfo.isDuplicate) continue;
        if (filter === 'dates' && !rowInfo.hasDateMismatch && !rowInfo.hasUnparseableDate)
          continue;
        if (filter === 'whitespace' && !rowInfo.hasWhitespaceIssue) continue;
        if (filter === 'formulas' && !rowInfo.hasFormulaRisk) continue;
      }
      if (query.length > 0) {
        const row = sheet.rows[i];
        if (!row || !rowMatchesQuery(row, query)) continue;
      }
      indices.push(i);
    }
    return { indices, total };
  }

  private renderHeader(params: VirtualGridRenderParams): void {
    const children: HTMLElement[] = [];

    const gutter = el(
      'div',
      {
        className: 'grid-hcell is-gutter',
        role: 'columnheader',
        attrs: { 'aria-colindex': 1 },
      },
      [params.viewMode === 'inspect' ? 'Row / Flag' : '#'],
    );
    gutter.style.width = `${this.gutterWidth}px`;
    gutter.style.flexBasis = `${this.gutterWidth}px`;
    children.push(gutter);

    this.cols.forEach((col, pos) => {
      const badges: DomChild[] = [];
      if (params.viewMode === 'inspect') {
        if (col.isEmpty) {
          badges.push(
            el(
              'span',
              {
                className: 'chip chip-drop',
                title: col.isDropped ? 'Empty column — will be dropped' : 'Empty column',
              },
              [col.isDropped ? 'Drop' : 'Empty'],
            ),
          );
        }
        if (col.isMixedDates) {
          badges.push(
            el(
              'span',
              { className: 'chip chip-date', title: 'Column contains mixed date formats' },
              ['Mixed dates'],
            ),
          );
        }
      }

      const displayName = col.headerPresent ? col.name : '(blank header)';
      const hcell = el(
        'div',
        {
          className: `grid-hcell${col.isDropped ? ' is-drop-col' : ''}`,
          role: 'columnheader',
          title: `${col.letter}: ${displayName}`,
          attrs: { 'aria-colindex': pos + 2 },
        },
        [
          el('div', { className: 'grid-col-top' }, [
            el('span', { className: 'grid-col-letter' }, [col.letter]),
            badges.length > 0 ? el('span', { className: 'grid-col-badges' }, badges) : null,
          ]),
          el('div', { className: 'grid-col-name' }, [displayName]),
        ],
      );
      hcell.style.width = `${col.width}px`;
      hcell.style.flexBasis = `${col.width}px`;
      children.push(hcell);
    });

    this.headerRow.replaceChildren(...children);
  }

  private scheduleRenderWindow(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.renderWindow();
    });
  }

  private renderWindow(): void {
    const params = this.params;
    if (!params || this.rowIndices.length === 0 || this.cols.length === 0) return;

    const total = this.rowIndices.length;
    const viewportHeight = this.scroller.clientHeight || 540;
    const scrollTop = this.scroller.scrollTop;

    const visibleStart = Math.floor(scrollTop / ROW_HEIGHT);
    const visibleEnd = Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT);
    const start = Math.max(0, visibleStart - OVERSCAN);
    const end = Math.min(total, visibleEnd + OVERSCAN);

    if (start === this.renderedStart && end === this.renderedEnd) return;
    this.renderedStart = start;
    this.renderedEnd = end;

    this.topSpacer.style.height = `${start * ROW_HEIGHT}px`;
    this.bottomSpacer.style.height = `${(total - end) * ROW_HEIGHT}px`;

    const fragment = document.createDocumentFragment();
    for (let i = start; i < end; i += 1) {
      const dataRowIndex = this.rowIndices[i];
      if (dataRowIndex === undefined) continue;
      fragment.appendChild(this.buildRow(params, dataRowIndex, i));
    }
    this.windowEl.replaceChildren(fragment);
  }

  private buildRow(
    params: VirtualGridRenderParams,
    dataRowIndex: number,
    displayPos: number,
  ): HTMLElement {
    const { sheet, analysis, cleaned, viewMode, options } = params;
    const isInspect = viewMode === 'inspect';
    const rowData =
      viewMode === 'cleaned' ? cleaned.rows[dataRowIndex] : sheet.rows[dataRowIndex];
    const rowInfo = isInspect ? analysis.rows[dataRowIndex] : undefined;

    const isEmptyRow = Boolean(isInspect && rowInfo?.isEmpty);
    const isDupRow = Boolean(isInspect && rowInfo?.isDuplicate);
    const isDupRemoved = Boolean(
      isInspect && rowInfo?.isDuplicateRemoved && options.removeDuplicates,
    );

    const rowClasses = ['grid-row'];
    if (isDupRow) rowClasses.push('is-dup-row');
    if (isDupRemoved) rowClasses.push('is-dup-removed');
    if (isEmptyRow) rowClasses.push('is-empty-row');

    const rowEl = el('div', {
      className: rowClasses.join(' '),
      role: 'row',
      attrs: { 'aria-rowindex': displayPos + 2 },
    });

    // Sticky row gutter
    const sourceLineNumber =
      viewMode === 'cleaned'
        ? (cleaned.keptRowIndices[dataRowIndex] ?? dataRowIndex) + 2
        : dataRowIndex + 2;

    const gutterChildren: DomChild[] = [];
    if (isInspect && rowInfo) {
      const stack: DomChild[] = [];
      if (rowInfo.isEmpty) {
        stack.push(
          el(
            'span',
            {
              className: 'chip chip-drop',
              title: options.dropEmptyRows ? 'Empty row — will be dropped' : 'Empty row',
            },
            [options.dropEmptyRows ? 'Drop' : 'Empty'],
          ),
        );
      } else if (rowInfo.isDuplicate && rowInfo.duplicateGroupId !== null) {
        stack.push(
          el('span', { className: 'chip chip-dup' }, [`DUP #${rowInfo.duplicateGroupId}`]),
        );
        if (options.removeDuplicates) {
          stack.push(
            el(
              'span',
              {
                className: rowInfo.isDuplicateRemoved ? 'chip chip-drop' : 'chip chip-keep',
                title: rowInfo.isDuplicateRemoved
                  ? 'Duplicate row will be removed'
                  : 'Primary row will be kept',
              },
              [rowInfo.isDuplicateRemoved ? 'Drop' : 'Keep'],
            ),
          );
        }
      }
      if (stack.length > 0) {
        gutterChildren.push(el('span', { className: 'grid-gutter-stack' }, stack));
      }
    }

    gutterChildren.push(
      el('span', { className: 'row-idx-group', title: `Row ${sourceLineNumber}` }, [
        String(sourceLineNumber),
      ]),
    );

    const gutter = el(
      'div',
      {
        className: 'grid-cell is-gutter',
        role: 'rowheader',
        attrs: { 'aria-colindex': 1 },
      },
      gutterChildren,
    );
    gutter.style.width = `${this.gutterWidth}px`;
    gutter.style.flexBasis = `${this.gutterWidth}px`;
    rowEl.appendChild(gutter);

    // Data cells
    const firstNonDroppedPos = this.cols.findIndex((c) => !c.isDropped);
    const emptyLabelPos = firstNonDroppedPos >= 0 ? firstNonDroppedPos : 0;
    for (let colPos = 0; colPos < this.cols.length; colPos += 1) {
      const col = this.cols[colPos];
      if (!col) continue;
      const raw = rowData?.[col.colIndex] ?? '';
      const cellClasses = ['grid-cell'];
      if (col.isDropped) cellClasses.push('is-drop-col');

      let content: DomChild[] = [];
      let title = raw;

      if (isEmptyRow && colPos === emptyLabelPos) {
        content = [
          el('span', { className: 'empty-row-label' }, [
            options.dropEmptyRows ? '(empty row — will drop)' : '(empty row)',
          ]),
        ];
        title = options.dropEmptyRows ? 'Empty row will be dropped' : 'Empty row';
      } else if (isInspect && !isEmptyRow) {
        const key = cellKey(dataRowIndex, col.colIndex);
        const wsFlag = analysis.whitespaceFlags.get(key);
        const dateFlag = analysis.dateFlags.get(key);
        const isUnparseableDate = analysis.unparseableDates.has(key);
        const isFormulaRisk = analysis.formulaRiskCells.has(key);

        if (isFormulaRisk) {
          cellClasses.push('is-fx-cell');
          content.push(
            el(
              'span',
              {
                className: 'chip chip-fx',
                title: options.neutralizeFormulas
                  ? 'Formula cell — will be neutralized with leading apostrophe'
                  : 'Potential formula injection risk (=, +, -, @)',
              },
              ['fx'],
            ),
          );
        }

        if (col.isMixedDates && dateFlag && dateFlag.raw !== dateFlag.formatted) {
          cellClasses.push('is-date-cell');
          content.push(...renderDateNodes(raw, dateFlag, options.normalizeDates));
          title = `${raw} → ${dateFlag.formatted}`;
        } else if (isUnparseableDate) {
          cellClasses.push('is-ws-cell');
          content.push(
            el('span', { className: 'cell-text' }, [raw]),
            el(
              'span',
              { className: 'chip chip-ws', title: 'Could not parse as a valid date' },
              ['Unparsed'],
            ),
          );
        } else if (wsFlag) {
          cellClasses.push('is-ws-cell');
          content.push(...renderWhitespaceNodes(raw, wsFlag));
          title = `Raw: ${JSON.stringify(raw)} → Trimmed: ${JSON.stringify(wsFlag.trimmed)}`;
        } else if (raw.length > 0) {
          content.push(el('span', { className: 'cell-text' }, [raw]));
        }
      } else if (raw.length > 0) {
        content = [el('span', { className: 'cell-text' }, [raw])];
      }

      const cellEl = el(
        'div',
        {
          className: cellClasses.join(' '),
          role: 'gridcell',
          title,
          attrs: { 'aria-colindex': colPos + 2 },
        },
        content,
      );
      cellEl.style.width = `${col.width}px`;
      cellEl.style.flexBasis = `${col.width}px`;
      rowEl.appendChild(cellEl);
    }

    return rowEl;
  }
}

function rowMatchesQuery(row: readonly string[], lowerQuery: string): boolean {
  for (let i = 0; i < row.length; i += 1) {
    const val = row[i];
    if (val !== undefined && val.toLowerCase().includes(lowerQuery)) {
      return true;
    }
  }
  return false;
}
