import { describe, expect, it } from 'vitest';
import {
  cleanWhitespace,
  detectWhitespaceIssues,
  hasLeadingOrTrailingOrInvisible,
  hasNonWhitespaceContent,
} from '../../src/core/whitespace';

describe('hasNonWhitespaceContent', () => {
  it('returns false for empty, space, tab, newline, NBSP, and zero-width-only strings', () => {
    expect(hasNonWhitespaceContent('')).toBe(false);
    expect(hasNonWhitespaceContent('   ')).toBe(false);
    expect(hasNonWhitespaceContent('\t\r\n')).toBe(false);
    expect(hasNonWhitespaceContent('\u00A0')).toBe(false);
    expect(hasNonWhitespaceContent('\u200B')).toBe(false);
    expect(hasNonWhitespaceContent('\u200C\u200D')).toBe(false);
    expect(hasNonWhitespaceContent('\uFEFF')).toBe(false);
    expect(hasNonWhitespaceContent(' \uFEFF\u200B\u00A0 ')).toBe(false);
  });

  it('returns true when visible characters exist', () => {
    expect(hasNonWhitespaceContent('a')).toBe(true);
    expect(hasNonWhitespaceContent('\uFEFFvalue')).toBe(true);
    expect(hasNonWhitespaceContent('  hello  ')).toBe(true);
  });
});

describe('hasLeadingOrTrailingOrInvisible', () => {
  it('detects edge spaces, NBSP, and zero-width characters', () => {
    expect(hasLeadingOrTrailingOrInvisible('')).toBe(false);
    expect(hasLeadingOrTrailingOrInvisible('clean text')).toBe(false);
    expect(hasLeadingOrTrailingOrInvisible('two  spaces')).toBe(false);
    expect(hasLeadingOrTrailingOrInvisible(' lead')).toBe(true);
    expect(hasLeadingOrTrailingOrInvisible('trail ')).toBe(true);
    expect(hasLeadingOrTrailingOrInvisible('a\u00A0b')).toBe(true);
    expect(hasLeadingOrTrailingOrInvisible('a\u200Bb')).toBe(true);
    expect(hasLeadingOrTrailingOrInvisible('a\u200Cb')).toBe(true);
    expect(hasLeadingOrTrailingOrInvisible('a\u200Db')).toBe(true);
    expect(hasLeadingOrTrailingOrInvisible('\uFEFFa')).toBe(true);
  });
});

describe('detectWhitespaceIssues', () => {
  it('returns empty array for empty or clean values', () => {
    expect(detectWhitespaceIssues('')).toEqual([]);
    expect(detectWhitespaceIssues('Elena Rostova')).toEqual([]);
    expect(detectWhitespaceIssues('Line 1\nLine 2')).toEqual([]);
  });

  it('detects each whitespace issue kind individually', () => {
    expect(detectWhitespaceIssues('  leading')).toEqual(['leading']);
    expect(detectWhitespaceIssues('trailing  ')).toEqual(['trailing']);
    expect(detectWhitespaceIssues('Northstar\u00A0Labs')).toEqual(['nbsp']);
    expect(detectWhitespaceIssues('Sofia\u200BPatel')).toEqual(['zero-width']);
    expect(detectWhitespaceIssues('A\u200CB')).toEqual(['zero-width']);
    expect(detectWhitespaceIssues('A\u200DB')).toEqual(['zero-width']);
    expect(detectWhitespaceIssues('\uFEFFHeader')).toEqual(['zero-width']);
    expect(detectWhitespaceIssues('Liam   OConnor')).toEqual(['internal-multi']);
    expect(detectWhitespaceIssues('A\t\tB')).toEqual(['internal-multi']);
  });

  it('detects combined issues and treats whitespace-only cells without trailing flag', () => {
    expect(detectWhitespaceIssues('  \uFEFFFoo\u00A0  Bar   ')).toEqual([
      'leading',
      'trailing',
      'nbsp',
      'zero-width',
      'internal-multi',
    ]);
    expect(detectWhitespaceIssues('   ')).toEqual(['leading']);
    expect(detectWhitespaceIssues('\u00A0\u200B')).toEqual(['leading', 'nbsp', 'zero-width']);
  });
});

describe('cleanWhitespace', () => {
  it('strips zero-width chars, normalizes NBSP to space, and trims edges', () => {
    expect(cleanWhitespace('', false)).toBe('');
    expect(cleanWhitespace('  Elena Rostova  ', false)).toBe('Elena Rostova');
    expect(cleanWhitespace('Northstar\u00A0Labs', false)).toBe('Northstar Labs');
    expect(cleanWhitespace('A\u200B\u200C\u200D\uFEFFB', false)).toBe('AB');
    expect(cleanWhitespace('\uFEFF\u00A0  ', false)).toBe('');
    expect(cleanWhitespace("Liam   O'Connor", false)).toBe("Liam   O'Connor");
  });

  it('collapses internal spaces/tabs only when enabled while preserving newlines', () => {
    expect(cleanWhitespace("  Liam   O'Connor  ", true)).toBe("Liam O'Connor");
    expect(cleanWhitespace('Col1\t\tCol2', true)).toBe('Col1 Col2');
    expect(cleanWhitespace('  Line   one\nLine   two  ', true)).toBe('Line one\nLine two');
    expect(cleanWhitespace('  Line one\nLine two  ', true)).toBe('Line one\nLine two');
    expect(cleanWhitespace('   ', true)).toBe('');
    expect(cleanWhitespace('already clean', true)).toBe('already clean');
  });
});
