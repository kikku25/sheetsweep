# Changelog

All notable changes to SheetSweep will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-27

### Added

- Initial local-only release of SheetSweep for inspecting and cleaning CSV, TSV, XLSX, XLS, XLSM, and ODS files entirely in the browser.
- Duplicate row detection and removal with keep-first/keep-last, case-insensitive, and trim-before-match options.
- Mixed date format detection (ISO, slash/dash/dot DMY/MDY/ambiguous, named-month, and Excel serial dates) with configurable ambiguity resolution and target normalization (`iso`, `us`, `eu`, `dmy-short`).
- Whitespace inspection and cleanup for leading, trailing, non-breaking space (NBSP), zero-width, and repeated internal whitespace.
- Empty column and empty row detection and removal.
- OWASP CWE-1236 formula-injection detection and opt-in neutralization.
- Inspect, cleaned, and original preview views with issue filters and cell-level before/after diffs.
- Local export to CSV, XLSX, and TSV with configurable UTF-8 BOM and CRLF/LF line endings.
- Build-time strict Content Security Policy plugin (`vite-plugins/csp.ts`) with `connect-src 'none'`.
- SheetJS `0.20.3` tarball dependency (`file:vendor/xlsx-0.20.3.tgz`, sourced from `cdn.sheetjs.com`) to remediate CVE-2023-30533 and CVE-2024-22363.
- Vitest unit testing with v8 coverage thresholds and Playwright E2E configuration (Desktop Chrome and Pixel 7).
- GitHub Actions CI, CodeQL, GitHub Pages deployment, Dependabot, issue templates, PR template, and open-source governance documentation.
