import { type WhitespaceIssueKind } from './types';

const NBSP_CHAR = '\u00A0';
const ZERO_WIDTH_RE = /(?:\u200B|\u200C|\u200D|\uFEFF)/;
const ZERO_WIDTH_GLOBAL_RE = /(?:\u200B|\u200C|\u200D|\uFEFF)+/g;
const NBSP_GLOBAL_RE = /\u00A0/g;
const LEADING_WS_RE = /^\s/;
const TRAILING_WS_RE = /\s$/;
const INTERNAL_MULTI_RE = /\S[ \t]{2,}\S/;
const RUN_MULTI_SPACES_RE = /[ \t]{2,}/g;
const NON_WS_RE = /\S/;

const EMPTY_ISSUES: readonly WhitespaceIssueKind[] = [];

export function hasNonWhitespaceContent(raw: string): boolean {
  if (raw.length === 0) {
    return false;
  }
  const stripped = ZERO_WIDTH_RE.test(raw) ? raw.replace(ZERO_WIDTH_GLOBAL_RE, '') : raw;
  return NON_WS_RE.test(stripped);
}

export function hasLeadingOrTrailingOrInvisible(raw: string): boolean {
  if (raw.length === 0) {
    return false;
  }
  return (
    LEADING_WS_RE.test(raw) ||
    TRAILING_WS_RE.test(raw) ||
    raw.includes(NBSP_CHAR) ||
    ZERO_WIDTH_RE.test(raw)
  );
}

export function detectWhitespaceIssues(raw: string): readonly WhitespaceIssueKind[] {
  if (raw.length === 0) {
    return EMPTY_ISSUES;
  }

  const hasNbsp = raw.includes(NBSP_CHAR);
  const hasZeroWidth = ZERO_WIDTH_RE.test(raw);
  const normalized =
    hasNbsp || hasZeroWidth
      ? raw.replace(ZERO_WIDTH_GLOBAL_RE, '').replace(NBSP_GLOBAL_RE, ' ')
      : raw;

  const trimmed = normalized.trim();
  const hasLeading = LEADING_WS_RE.test(normalized);
  const hasTrailing = trimmed.length > 0 && TRAILING_WS_RE.test(normalized);
  const hasInternalMulti = trimmed.length > 0 && INTERNAL_MULTI_RE.test(trimmed);

  if (!hasLeading && !hasTrailing && !hasNbsp && !hasZeroWidth && !hasInternalMulti) {
    return EMPTY_ISSUES;
  }

  const kinds: WhitespaceIssueKind[] = [];
  if (hasLeading) {
    kinds.push('leading');
  }
  if (hasTrailing) {
    kinds.push('trailing');
  }
  if (hasNbsp) {
    kinds.push('nbsp');
  }
  if (hasZeroWidth) {
    kinds.push('zero-width');
  }
  if (hasInternalMulti) {
    kinds.push('internal-multi');
  }
  return kinds;
}

export function cleanWhitespace(raw: string, collapseInternal: boolean): string {
  if (raw.length === 0) {
    return raw;
  }

  const stripped = ZERO_WIDTH_RE.test(raw) ? raw.replace(ZERO_WIDTH_GLOBAL_RE, '') : raw;
  const spaced = stripped.includes(NBSP_CHAR)
    ? stripped.replace(NBSP_GLOBAL_RE, ' ')
    : stripped;
  const trimmed = spaced.trim();

  if (!collapseInternal || trimmed.length === 0 || !INTERNAL_MULTI_RE.test(trimmed)) {
    return trimmed;
  }

  return trimmed.replace(RUN_MULTI_SPACES_RE, ' ');
}
