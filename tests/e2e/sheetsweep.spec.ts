import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';

const BASE_ORIGIN = 'http://127.0.0.1:4173';
const VERIFY_DIR = path.resolve(process.cwd(), 'test-results', 'verify');

test.use({ colorScheme: 'light' });

test.describe('SheetSweep E2E', () => {
  const externalRequests: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    externalRequests.length = 0;
    consoleErrors.length = 0;
    pageErrors.length = 0;

    page.on('request', (req) => {
      const url = req.url();
      if (
        !url.startsWith(BASE_ORIGIN) &&
        !url.startsWith('data:') &&
        !url.startsWith('blob:')
      ) {
        externalRequests.push(url);
      }
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/');
  });

  test.afterEach(() => {
    expect(externalRequests, 'unexpected external network requests').toEqual([]);
    expect(consoleErrors, 'unexpected console errors').toEqual([]);
    expect(pageErrors, 'unexpected uncaught page errors').toEqual([]);
  });

  test('landing view renders hero, privacy badge, dropzone, and no horizontal overflow', async ({
    page,
  }, testInfo) => {
    await expect(page.getByRole('heading', { name: /Clean messy CSV/i })).toBeVisible();
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await expect(page.getByTestId('sample-btn')).toBeVisible();
    if (testInfo.project.name === 'Desktop Chrome') {
      await expect(page.getByText('100% Local · Zero Uploads')).toBeVisible();
    } else {
      await expect(page.locator('.trust-badge')).toBeVisible();
    }
    await expect(page.getByText(/Files are parsed directly in browser memory/i)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(overflow, 'horizontal overflow detected on landing view').toBe(true);

    if (testInfo.project.name === 'Desktop Chrome') {
      fs.mkdirSync(VERIFY_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(VERIFY_DIR, '01-landing-light.png'),
        fullPage: true,
      });
    }
  });

  test('sample dataset flow, toggles, quick actions, modes, filters, and search focus', async ({
    page,
  }, testInfo) => {
    await page.getByTestId('sample-btn').click();

    await expect(page.getByTestId('kpi-rows')).toContainText('32 → 27');
    await expect(page.getByTestId('kpi-cols')).toContainText('9 → 7');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(overflow, 'horizontal overflow detected on workspace view').toBe(true);

    const grid = page.getByTestId('virtual-grid');
    await expect(grid).toBeVisible();
    await expect(grid).toContainText('Mixed dates');
    await expect(grid).toContainText('DUP #1');
    await expect(grid).toContainText('Drop');
    await expect(grid).toContainText('2026-10-14');

    if (testInfo.project.name === 'Desktop Chrome') {
      fs.mkdirSync(VERIFY_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(VERIFY_DIR, '02-workspace-inspect-light.png'),
        fullPage: true,
      });
    }
    if (testInfo.project.name === 'Pixel 7') {
      fs.mkdirSync(VERIFY_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(VERIFY_DIR, '05-mobile-workspace.png'),
        fullPage: true,
      });
    }

    // Toggle switches dynamically update KPIs & aria-checked
    const dupSwitch = page.getByTestId('switch-removeDuplicates');
    await expect(dupSwitch).toHaveAttribute('aria-checked', 'true');
    await dupSwitch.click();
    await expect(dupSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('kpi-rows')).toContainText('32 → 30');
    await dupSwitch.click();
    await expect(dupSwitch).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('kpi-rows')).toContainText('32 → 27');

    const colSwitch = page.getByTestId('switch-dropEmptyColumns');
    await colSwitch.click();
    await expect(colSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('kpi-cols')).toContainText('9 → 9');
    await colSwitch.click();
    await expect(page.getByTestId('kpi-cols')).toContainText('9 → 7');

    // Reset Toggles & Clean All
    await page.getByTestId('reset-toggles-btn').click();
    await expect(page.getByTestId('kpi-rows')).toContainText('32 → 32');
    await expect(page.getByTestId('kpi-cols')).toContainText('9 → 9');
    await expect(page.getByTestId('kpi-changes')).toHaveText('0');

    await page.getByTestId('clean-all-btn').click();
    await expect(page.getByTestId('kpi-rows')).toContainText('32 → 27');
    await expect(page.getByTestId('kpi-cols')).toContainText('9 → 7');

    // Filter pills
    await page.getByTestId('filter-duplicates').click();
    await expect(grid).toContainText('DUP #1');
    await expect(page.getByText(/Showing 6 of 32 rows/)).toBeVisible();

    await page.getByTestId('filter-dates').click();
    await expect(grid).toContainText('TBD');

    await page.getByTestId('filter-whitespace').click();
    await expect(grid).toContainText('Elena Rostova');

    await page.getByTestId('filter-empty-cols').click();
    await expect(grid).toContainText('Legacy Fax');

    await page.getByTestId('filter-formulas').click();
    await expect(page.getByText(/Showing 1 of 32 rows/)).toBeVisible();
    await expect(grid).toContainText('HYPERLINK');

    await page.getByTestId('filter-all').click();
    await expect(page.getByText(/Showing 32 of 32 rows/)).toBeVisible();

    // Search keeps focus while typing
    const search = page.getByTestId('search-input');
    await search.click();
    await search.type('Marcus');
    await expect(search).toBeFocused();
    await expect(page.getByText(/Showing 2 of 32 rows/)).toBeVisible();
    await search.fill('');
    await expect(search).toBeFocused();

    // Change summary drawer
    await page.getByTestId('summary-toggle').click();
    await expect(page.getByTestId('summary-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/Duplicates dropped: 3/)).toBeVisible();

    // View modes: Cleaned Output & Original
    await page.getByTestId('view-mode-cleaned').click();
    await expect(page.getByText(/Showing 27 of 27 rows/)).toBeVisible();
    if (testInfo.project.name === 'Desktop Chrome') {
      fs.mkdirSync(VERIFY_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(VERIFY_DIR, '03-workspace-cleaned-light.png'),
        fullPage: true,
      });
    }

    await page.getByTestId('view-mode-original').click();
    await expect(page.getByText(/Showing 32 of 32 rows/)).toBeVisible();
    await expect(grid).toContainText('Legacy Fax');
  });

  test('escapes XSS payload in uploaded CSV without executing script', async ({ page }) => {
    const payload = '<img src=x onerror="window.__xss=1">';
    const csv = `ID,Name,Comment\r\n1,Alice,"${payload.replace(/"/g, '""')}"\r\n2,Bob,Safe\r\n`;

    await page.getByTestId('file-input').setInputFiles({
      name: 'xss-test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf-8'),
    });

    const grid = page.getByTestId('virtual-grid');
    await expect(grid).toContainText(payload);

    const xssFlag = await page.evaluate(() => (window as { __xss?: unknown }).__xss);
    expect(xssFlag).toBeUndefined();
    await expect(grid.locator('img')).toHaveCount(0);
  });

  test('uploads multi-sheet XLSX and switches sheets cleanly', async ({ page }) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['ID', 'City'],
        ['1', 'Seattle'],
        ['2', 'Austin'],
      ]),
      'Locations',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['SKU', 'Price', 'Qty'],
        ['A-10', '19.99', '5'],
      ]),
      'Inventory',
    );
    const bytes = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    await page.getByTestId('file-input').setInputFiles({
      name: 'multi-sheet.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: bytes,
    });

    await expect(page.getByTestId('kpi-rows')).toContainText('2 → 2');
    await expect(page.getByTestId('kpi-cols')).toContainText('2 → 2');
    await expect(page.getByTestId('virtual-grid')).toContainText('Seattle');

    await page.getByTestId('sheet-tab-1').click();
    await expect(page.getByTestId('sheet-tab-1')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('kpi-rows')).toContainText('1 → 1');
    await expect(page.getByTestId('kpi-cols')).toContainText('3 → 3');
    await expect(page.getByTestId('virtual-grid')).toContainText('A-10');
  });

  test('downloads real cleaned CSV and XLSX with formula neutralization verified', async ({
    page,
  }) => {
    await page.getByTestId('sample-btn').click();
    await expect(page.getByTestId('kpi-rows')).toContainText('32 → 27');

    // Download cleaned CSV
    const csvDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-btn').click();
    const csvDownload = await csvDownloadPromise;
    expect(csvDownload.suggestedFilename()).toBe('q4_customer_orders_messy.cleaned.csv');

    const csvPath = await csvDownload.path();
    expect(csvPath).not.toBeNull();
    const rawCsv = fs.readFileSync(csvPath, 'utf-8');
    expect(rawCsv.startsWith('\uFEFF')).toBe(true);

    const parsedCsv = Papa.parse<string[]>(rawCsv.slice(1), { header: false });
    expect(parsedCsv.data).toHaveLength(28); // 1 header + 27 data rows
    expect(parsedCsv.data[0]).toHaveLength(7); // 2 empty cols dropped
    expect(parsedCsv.data[1]?.[1]).toBe('Elena Rostova'); // trimmed
    expect(parsedCsv.data[3]?.[2]).toBe('2026-10-14'); // normalized ISO date
    expect(rawCsv).not.toContain('10/14/2026');

    // No duplicate Order IDs (case-insensitive)
    const ids = parsedCsv.data.slice(1).map((r) => (r[0] ?? '').toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);

    // Enable neutralize formulas & download XLSX
    const fxSwitch = page.getByTestId('switch-neutralizeFormulas');
    await fxSwitch.click();
    await expect(fxSwitch).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('export-format-xlsx').click();

    const xlsxDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-btn').click();
    const xlsxDownload = await xlsxDownloadPromise;
    expect(xlsxDownload.suggestedFilename()).toBe('q4_customer_orders_messy.cleaned.xlsx');

    const xlsxPath = await xlsxDownload.path();
    expect(xlsxPath).not.toBeNull();
    const xlsxBytes = fs.readFileSync(xlsxPath);
    const wb = XLSX.read(xlsxBytes, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]!]!;
    const range = XLSX.utils.decode_range(ws['!ref']!);
    expect(range.e.r).toBe(27); // 28 rows (0..27)
    expect(range.e.c).toBe(6); // 7 cols (0..6)

    // Verify formula cell is neutralized string with no .f property
    let foundNeutralized = false;
    for (let r = 1; r <= range.e.r; r += 1) {
      const addr = XLSX.utils.encode_cell({ r, c: 6 }); // Notes column
      const cell = ws[addr] as XLSX.CellObject | undefined;
      if (cell && typeof cell.v === 'string' && cell.v.includes('HYPERLINK')) {
        expect(cell.t).toBe('s');
        expect(cell.f).toBeUndefined();
        expect(cell.v.startsWith("'=HYPERLINK(")).toBe(true);
        foundNeutralized = true;
      }
    }
    expect(foundNeutralized).toBe(true);
  });

  test('persists dark theme across reload and supports keyboard toggle on switches', async ({
    page,
  }, testInfo) => {
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.getByTestId('sample-btn').click();
    await expect(page.getByTestId('virtual-grid')).toBeVisible();

    if (testInfo.project.name === 'Desktop Chrome') {
      fs.mkdirSync(VERIFY_DIR, { recursive: true });
      await page.screenshot({
        path: path.join(VERIFY_DIR, '04-workspace-dark.png'),
        fullPage: true,
      });
    }

    // Keyboard activation on switch
    const dupSwitch = page.getByTestId('switch-removeDuplicates');
    await dupSwitch.focus();
    await expect(dupSwitch).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dupSwitch).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Space');
    await expect(dupSwitch).toHaveAttribute('aria-checked', 'true');

    // Return to light mode
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});
