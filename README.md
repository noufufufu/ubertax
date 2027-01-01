# ubertax

A bookkeeping and blue-return (青色申告) tax-filing assistant web application for food delivery couriers in Japan.  
Import official periodic settlement statements from **Uber Eats** (weekly PDF), **Demae-can** (semi-monthly PDF), and **RocketNow** (weekly payout statement), automatically generate double-entry journal entries and trial balances, and export ready-to-import CSV files for major Japanese accounting software.

## Features

- **Unified Periodic Settlement Pipeline**:
  - **Uber Eats**: Weekly earnings statements (PDF)
  - **Demae-can (出前館)**: Semi-monthly payment notification statements (PDF)
  - **RocketNow**: Weekly payout statements (manual entry / bulk text paste / AI-assisted import)
  - **Custom Journals (CSV乗合)**: Support for additional custom income/expense journal sheets merged on export
- **In-Browser PDF Extraction**: Extracts structured figures from official statement PDFs directly in the browser via [`pdfstencil`](https://github.com/noufufufu/pdfstencil) and `pdfjs-dist`.
- **Flexible Double-Entry Bookkeeping**:
  - Automatic fiscal-year boundary split (`12/31`) or closing-date mode for year-crossing weekly statements
  - Gross-basis accounting, cash-offset omission mode, and optional intermediate account (`未収入金` / `未払金`) mode for bank reconciliation
  - Integrated trial balance, monthly trends, and multi-service bank event summary
- **Accounting Software Export (4 Formats)**:
  - **Yayoi (やよいの青色申告 オンライン)** — Shift-JIS, 25 columns
  - **freee 会計** — UTF-8 (BOM), 33 columns
  - **Money Forward クラウド確定申告** — UTF-8 (BOM), 27 columns
  - **Freeway Keiri Lite (フリーウェイ経理 Lite)** — Shift-JIS, 17 columns (`KAI0000-Shiwake.csv`)
- **WebMCP Support**: Exposes structured tools for WebMCP-compatible browsers (e.g., Gemini in Chrome) to inspect summaries, trial balances, and assist statement imports.

---

## 概要・特徴（日本語）

日本の青色申告を行うフードデリバリー配達員向けの確定申告・記帳補助 Web アプリケーションです。  
**Uber Eats**（週次売上明細 PDF）、**出前館**（半月支払通知書 PDF）、**RocketNow**（週次支払明細）の公式期間精算明細を取り込み、複式簿記の仕訳帳・試算表を自動生成して、主要会計ソフト向けのインポート用 CSV を出力できます。

- **ロックなしの 4 ステップ・パイプライン型ワークスペース**:
  1. **明細を取り込む**（サービス選択・Uber PDF / 出前館 PDF / RocketNow）
  2. **記帳ルール**（消費税区分・期首残高＋上級者向け帳簿スタイル折りたたみ）
  3. **残高・銀行確認**（期間別残高試算表＋任意の銀行取引突合チェック）
  4. **CSV 書き出し**（4 大会計ソフト対応＋追加仕訳シート相乗り）
- **ブラウザ内 PDF 抽出**: [`pdfstencil`](https://github.com/noufufufu/pdfstencil) と `pdfjs-dist` を用いて、公式明細 PDF からブラウザ上で直接金額・期間を読み取ります。
- **4 つの会計ソフト形式へ一括書き出し**: やよいの青色申告 オンライン（Shift-JIS）、freee 会計（UTF-8 BOM）、マネーフォワード クラウド確定申告（UTF-8 BOM）、フリーウェイ経理 Lite（Shift-JIS）に対応。
- **WebMCP 対応**: WebMCP 対応ブラウザから、集計照会・試算表確認・明細取り込みを AI に補助させることができます。

---

## Tech Stack

- **Framework**: Vue 3 (`<script setup>`), TypeScript, Pinia, Vue Router
- **Build & Test**: Vite 8, Vitest 5, `vue-tsc`
- **Data & PDF Processing**: [`pdfstencil`](https://github.com/noufufufu/pdfstencil), `pdfjs-dist`, `papaparse`, `jsonata`

---

## Getting Started

### Prerequisites

- **Node.js** `>= 22.13.0` (required by `pdfstencil`)
- **npm**

### Installation & Local Development

```bash
npm install
npm run dev
```

### Build & Verification

```bash
# Type-check
npm run typecheck

# Run unit tests (uses self-contained dummy fixtures under tests/fixtures/)
npm run test:run

# Production build (outputs to dist/)
npm run build
```

---

## Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Start Vite development server |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview the `dist/` production build locally |
| `npm run build:cloudflare` | Build minified bundle into `cloudflare/` and copy local `nekonote` guide page |
| `npm run preview:cloudflare` | Preview the `cloudflare/` output locally |
| `npm run typecheck` | Run `vue-tsc --noEmit` |
| `npm run test` | Run Vitest in watch mode |
| `npm run test:run` | Run all public unit & specification tests once |
| `npm run test:specs` | Run only specification tests (`tests/specs/`) |
| `npm run sample:fixtures` | Build normalized fixtures and `fixture-manifest.json` from an external sample directory |
| `npm run test:samples` | Build fixtures and run dynamic reconciliation tests against external real sample data |
| `npm run verify:uber-pdf` | Verify the browser Uber PDF loader against real PDFs in the external sample directory |
| `npm run verify:dmc-pdf` | Verify the browser DMC PDF loader against real PDFs in the external sample directory |
| `npm run reports:fetch` | Fetch redacted PDF trouble reports from Cloudflare KV and replay `pdfstencil` rules |
| `npm run reports:replay` | Replay saved PDF trouble reports locally with `pdfstencil` |

---

## Project Structure

```text
src/
  app/            # Vue views, components, Pinia stores, router, localStorage adapters, WebMCP
  domain/
    ledger/       # Generic double-entry accounting engine, period runner, chart of accounts, trial balance
    uberPdf/      # Uber Eats weekly PDF loader & bookkeeper
    dmc/          # Demae-can PDF loader, normalizer & bookkeeper
    rocketnow/    # RocketNow parser & bookkeeper
    customJournal/# Additional income/expense journal sheets
    pdf/          # Shared pdfstencil runtime wrapper
  export/         # Accounting software CSV exporters (yayoi, freee, moneyforward, freeway)
  util/           # Date, period, and currency formatters
scripts/          # Build, fixture generation, and verification scripts
tests/
  fixtures/       # Public synthetic CSV & JSON datasets used by unit and spec tests
  specs/          # Specification conformance tests (1-to-1 with docs specifications)
  samples/        # External real-data reconciliation tests (excluded from default test:run)
```

---

## License & Disclaimer

Copyright (c) 2026 noufufufu. All Rights Reserved.

This software is provided "AS IS", without warranty of any kind. The author shall not be liable for any damages arising from the use of this software.  
本ソフトウェアは「現状のまま（AS IS）」で提供され、一切の保証を行いません。利用によって生じたいかなる損害についても作者は責任を負いません。
