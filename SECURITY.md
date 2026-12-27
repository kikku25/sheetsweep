# Security Policy

## Local-Only Threat Model

SheetSweep is a static, client-side web application. It has no backend server, no database, no user accounts, no telemetry, and makes no outbound network requests at runtime.

Primary threat boundaries:

1. **Untrusted spreadsheet inputs:** Malicious CSV/TSV/Excel/ODS files may contain crafted XML/ZIP payloads, extreme row/column counts, regular-expression triggers, XSS payloads in cell text or headers, or spreadsheet formula-injection strings.
2. **Browser execution & supply chain:** Compromised dependencies or accidental HTML/script sinks could expose data held in browser memory.
3. **Downstream export consumers:** Opening a cleaned CSV/TSV/XLSX file in Excel, LibreOffice Calc, or Google Sheets may evaluate cell values starting with formula characters.

## Hardening Measures

### SheetJS `0.20.3` (Avoids Vulnerable npm `0.18.5`)

The legacy `xlsx` package on the public npm registry stopped receiving updates at `0.18.5`, which is vulnerable to:

- **CVE-2023-30533:** Prototype Pollution in SheetJS prior to `0.19.3`
- **CVE-2024-22363:** Regular Expression Denial of Service (ReDoS) in SheetJS prior to `0.20.2`

SheetSweep pins `xlsx` to the official SheetJS `0.20.3` tarball (`file:vendor/xlsx-0.20.3.tgz`, sourced from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), which fixes both advisories.

### Formula Injection Neutralization (OWASP CWE-1236)

SheetSweep detects cells posing spreadsheet formula-injection risk and provides an opt-in cleaning toggle to neutralize them prior to export. Because neutralization modifies cell values, it is configurable per workflow and clearly surfaced in the UI summary and cell diff view.

### XSS-Safe Rendering

All parsed headers, cell values, warnings, and filenames are rendered via safe DOM APIs with zero `innerHTML`, `outerHTML`, or `document.write` usage.

### Strict Content Security Policy

Production builds inject the following CSP meta tag via `vite-plugins/csp.ts`:

```text
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'none'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'
```

**Note for self-hosters (`frame-ancestors`):** Browsers ignore `frame-ancestors` inside `<meta http-equiv="Content-Security-Policy">` tags. If you self-host `dist/` behind a reverse proxy or CDN, send an HTTP response header such as:

```text
Content-Security-Policy: frame-ancestors 'none'
X-Frame-Options: DENY
```

### Resource Limits

To limit browser memory exhaustion and UI hangs on malformed or oversized files, SheetSweep enforces bounded file-size, row, column, and sheet limits during parsing and surfaces an explicit truncation warning whenever an input exceeds safe bounds.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `0.1.x` | Yes       |

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public GitHub issues.

Report privately via one of the following channels:

1. **GitHub Private Vulnerability Reporting:** Open a draft advisory in the repository's **Security** tab (if enabled).
2. **Email:** `kikku.me@gmail.com` with subject `[SheetSweep Security] <short summary>`.

Include a description of the issue, reproduction steps using a minimal synthetic file (never confidential data), and potential impact. You can expect an acknowledgment within 7 days and coordinated disclosure once a fix is ready.
