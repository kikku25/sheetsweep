# SheetSweep

Local-only CSV & Excel quick-cleaner that flags duplicate rows, mixed date formats, trailing and invisible whitespace, empty columns and rows, and formula-injection risks — with one-click cleaning directly in your browser.

[![CI](https://github.com/kikku25/Sheet-Sweep/actions/workflows/ci.yml/badge.svg)](https://github.com/kikku25/Sheet-Sweep/actions/workflows/ci.yml)
[![CodeQL](https://github.com/kikku25/Sheet-Sweep/actions/workflows/codeql.yml/badge.svg)](https://github.com/kikku25/Sheet-Sweep/actions/workflows/codeql.yml)
[![Pages](https://github.com/kikku25/Sheet-Sweep/actions/workflows/pages.yml/badge.svg)](https://kikku25.github.io/Sheet-Sweep/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)

**Live Demo:** [https://kikku25.github.io/Sheet-Sweep/](https://kikku25.github.io/Sheet-Sweep/)

## What It Catches & Cleans

Supported inputs: **CSV**, **TSV**, **XLSX**, **XLS**, **XLSM**, and **ODS**. Supported exports: **CSV**, **XLSX**, and **TSV** (with configurable UTF-8 BOM and CRLF/LF line endings for delimited exports).

| Issue                           | What Is Detected                                                                                              | Cleaning Control                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Duplicates                      | Exact or normalized duplicate row groups                                                                      | Keep first or last occurrence; optional case-insensitive matching and trim-before-match |
| Mixed Dates                     | ISO (`YYYY-MM-DD`, ISO datetime), slash/dash/dot DMY/MDY/ambiguous, named-month dates, and Excel serial dates | Resolve ambiguity (`auto`, `dmy`, `mdy`) and normalize to ISO, US, EU, or short DMY     |
| Trailing & Invisible Whitespace | Leading/trailing spaces, non-breaking spaces (NBSP), zero-width characters, and repeated internal spaces      | Trim and strip invisible whitespace; optional collapse of internal whitespace runs      |
| Empty Columns & Rows            | Columns and rows with no values                                                                               | Drop empty columns and/or empty rows independently                                      |
| Formula Injection Guard         | Cells at risk of spreadsheet formula execution (OWASP CWE-1236)                                               | Flag risky cells and optionally neutralize them during cleaning/export                  |

## 5-Second Workflow

1. **Drop a file** (CSV, TSV, XLSX, XLS, XLSM, ODS) — or load the built-in sample sheet.
2. **Inspect flagged issues** using summary counts and filters (`all`, `issues`, `duplicates`, `dates`, `whitespace`, `empty-cols`, `formulas`).
3. **Adjust cleaning toggles** for duplicate strategy, date target and ambiguity order, whitespace trimming, empty row/column removal, and formula neutralization.
4. **Compare views** (`inspect`, `cleaned`, `original`) and review cell-level before/after diffs.
5. **Export cleanly** as CSV, XLSX, or TSV — nothing ever leaves your device.

## Privacy & Security Architecture

SheetSweep is built as a zero-backend, zero-telemetry static web app:

- **100% client-side execution:** All parsing, analysis, cleaning, previewing, and export generation run in browser memory. Files are never uploaded anywhere.
- **Strict production CSP:** At build time, `vite-plugins/csp.ts` injects a `<meta http-equiv="Content-Security-Policy">` tag with `connect-src 'none'`:

  ```text
  default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'none'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'
  ```

- **Patched SheetJS tarball (`0.20.3`):** The npm registry `xlsx` package remains frozen at `0.18.5`, which is affected by `CVE-2023-30533` (Prototype Pollution) and `CVE-2024-22363` (ReDoS). SheetSweep vendors the official SheetJS `0.20.3` tarball from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` at `vendor/xlsx-0.20.3.tgz`, which includes fixes for both advisories.
- **XSS-safe DOM rendering:** Spreadsheet cells and metadata are rendered with safe DOM APIs and zero `innerHTML` / `outerHTML` / `document.write` sinks.
- **Formula-injection protection:** Optional OWASP CWE-1236 neutralization protects downstream spreadsheet users when exporting untrusted cells.

See [SECURITY.md](SECURITY.md) for the full threat model and self-hosting notes (including setting the HTTP-only `frame-ancestors 'none'` header).

### Data Flow

```mermaid
flowchart LR
  File["Local File (CSV/TSV/XLSX/XLS/XLSM/ODS)"] --> Limits["Safety Guards & Parser (PapaParse / SheetJS 0.20.3)"]
  Limits --> Analyze["Issue Analyzer (Duplicates, Dates, Whitespace, Empty, Formulas)"]
  Analyze --> UI["Safe DOM Inspector & Diff Views"]
  Analyze --> Clean["One-Click Cleaner"]
  Clean --> Export["Local Export (CSV / XLSX / TSV)"]
```

## Keyboard & Accessibility

- Semantic HTML landmarks, labeled controls, and accessible table structure.
- Keyboard-operable file selection, filters, cleaning options, view switchers, and export controls with visible focus indicators.
- Screen-reader friendly status feedback and respect for `prefers-reduced-motion`.

## Local Development & Scripts

**Prerequisite:** Node.js `>=20` (CI runs Node.js 24).

```bash
npm ci
npm run dev
```

| Script          | Command                                                                                      | Purpose                                              |
| --------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `dev`           | `vite`                                                                                       | Start local dev server on port 5173                  |
| `build`         | `vite build`                                                                                 | Build production bundle into `dist/` with strict CSP |
| `preview`       | `vite preview --port 4173 --strictPort`                                                      | Serve `dist/` locally on port 4173                   |
| `typecheck`     | `tsc --noEmit`                                                                               | Run strict TypeScript type checking                  |
| `lint`          | `eslint .`                                                                                   | Run ESLint 10 with type-checked rules                |
| `format`        | `prettier --write .`                                                                         | Format files with Prettier                           |
| `format:check`  | `prettier --check .`                                                                         | Verify formatting without modifying files            |
| `test`          | `vitest run`                                                                                 | Run unit tests once                                  |
| `test:watch`    | `vitest`                                                                                     | Run unit tests in watch mode                         |
| `test:coverage` | `vitest run --coverage`                                                                      | Run unit tests with v8 coverage thresholds           |
| `test:e2e`      | `playwright test`                                                                            | Run Playwright E2E tests (Desktop Chrome & Pixel 7)  |
| `check`         | `npm run typecheck && npm run lint && npm run format:check && npm run test && npm run build` | Run core verification suite                          |

## Project Structure

```text
.
├── .github/
│   ├── ISSUE_TEMPLATE/     # Bug report, feature request, and config
│   ├── workflows/          # CI, CodeQL, and GitHub Pages workflows
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── dependabot.yml
├── src/
│   ├── core/               # Types, analysis, cleaning, date/whitespace logic, sample data
│   ├── io/                 # File parsing and export builders
│   ├── security/           # Input guards and formula/XSS safety helpers
│   ├── styles/             # Stylesheets
│   └── ui/                 # Zero-framework DOM rendering and interactions
├── tests/
│   ├── unit/               # Vitest unit tests
│   └── e2e/                # Playwright end-to-end tests
├── vendor/
│   └── xlsx-0.20.3.tgz     # Official SheetJS 0.20.3 tarball (CVE-patched)
├── vite-plugins/
│   └── csp.ts              # Build-time strict CSP meta tag plugin
├── eslint.config.js
├── package.json
├── playwright.config.ts
├── tsconfig.json
├── vite.config.ts
└── vitest.config.ts
```

## Tech Stack

- **Runtime:** Zero-framework TypeScript (ES2022, strict mode)
- **Bundler:** Vite 8 (`base: './'`, `sourcemap: false`, `assetsInlineLimit: 0`)
- **Parsing & Export:** [SheetJS 0.20.3](https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz) and [PapaParse 5](https://www.papaparse.com/)
- **Testing:** Vitest 5 (`jsdom`, `@vitest/coverage-v8`) and Playwright (Desktop Chrome & Pixel 7)
- **Code Quality:** ESLint 10 (`typescript-eslint` `recommendedTypeChecked`) and Prettier 3

## Contributing & License

Contributions are welcome — please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening a pull request.

Released under the [MIT License](LICENSE).
