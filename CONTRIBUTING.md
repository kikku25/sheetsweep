# Contributing to SheetSweep

Thanks for contributing to SheetSweep! Keep every change focused, tested, and faithful to SheetSweep's 100% local-only architecture.

## Prerequisites

- **Node.js** `>=20` (CI runs Node.js 24)
- **npm** (included with Node.js)

## Setup

```bash
git clone https://github.com/kikku25/Sheet-Sweep.git
cd Sheet-Sweep
npm ci
```

If you plan to run end-to-end tests locally, install Playwright's Chromium binary once:

```bash
npx playwright install --with-deps chromium
```

## Development Scripts

| Script                  | Description                                              |
| ----------------------- | -------------------------------------------------------- |
| `npm run dev`           | Start the Vite dev server on port 5173                   |
| `npm run typecheck`     | Run strict TypeScript checks (`tsc --noEmit`)            |
| `npm run lint`          | Run ESLint 10 with type-checked rules                    |
| `npm run format`        | Auto-format the repository with Prettier                 |
| `npm run format:check`  | Check formatting without changing files                  |
| `npm run test`          | Run Vitest unit tests once                               |
| `npm run test:watch`    | Run Vitest in watch mode                                 |
| `npm run test:coverage` | Run Vitest with v8 coverage enforcement                  |
| `npm run build`         | Build the production bundle into `dist/`                 |
| `npm run test:e2e`      | Run Playwright E2E tests against `vite preview`          |
| `npm run check`         | Run typecheck, lint, format check, unit tests, and build |

## Code Style & Constraints

- **Zero-framework TypeScript:** Keep dependencies minimal and preserve strict compiler options (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`).
- **ESLint:** Follow `eslint.config.js` (`recommendedTypeChecked`, inline `import type`, `no-floating-promises`, `switch-exhaustiveness-check`, `eqeqeq`, `no-console` allowing only `warn`/`error`).
- **Prettier:** Single quotes, trailing commas (`all`), semicolons, 2-space indentation, 96-character print width.
- **Local-only guarantee:** Do not add network calls, telemetry, remote fonts/scripts, or analytics.
- **Safe DOM rendering:** Do not introduce `innerHTML`, `outerHTML`, or `document.write`.

## Testing Expectations

- Add or update Vitest unit tests under `tests/unit/` for changes in `src/core/` or `src/security/`.
- Coverage thresholds enforced by `vitest.config.ts` (for `src/core/**/*.ts` and `src/security/**/*.ts`, excluding `types.ts`, `index.ts`, and `sample.ts`):
  - Lines: **85%**
  - Functions: **85%**
  - Branches: **75%**
  - Statements: **85%**
- Add or update Playwright tests under `tests/e2e/` for UI, workflow, or export behavior changes. Both Desktop Chrome and Pixel 7 projects must pass.

## Pull Request Guidelines

1. Branch from `main` with a descriptive branch name.
2. Keep pull requests focused on a single concern.
3. Run `npm run check` (and `npm run test:coverage` + `npm run test:e2e` when relevant) before pushing.
4. Update documentation if user-facing behavior, options, or scripts changed.
5. Complete the checklist in [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md).

## Reporting Bugs

- Open a bug report using the [bug report template](.github/ISSUE_TEMPLATE/bug_report.yml).
- Never attach sensitive or real personal spreadsheets — provide a minimal synthetic example instead.
- For security vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
