import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createExportContext,
  freeeFormat,
  freewayFormat,
  moneyForwardFormat,
  runExport,
  yayoiFormat,
} from '../src/export/index.ts'
import { buildUberPdfJournal, type UberWeeklyStatement } from '../src/domain/uberPdf/index.ts'

const sampleStatements: UberWeeklyStatement[] = [
  // Week 1: 売上 + 現金代引き + 返還送金(過剰送金あり)
  {
    sourceFileName: '2026-01-05.pdf',
    pageCount: 1,
    period: {
      periodKey: '2026-01-05..2026-01-11',
      startDate: '2026-01-05',
      endDate: '2026-01-11',
      startYear: 2026,
      endYear: 2026,
      crossesYearBoundary: false,
      rawPeriod: '1月5日(月)〜1月11日(日)',
    },
    openingBalance: 0,
    sales: 2200,
    pastWeekEvents: 0,
    refundsAndExpenses: 0,
    payoutTotal: 2200,
    cashReceived: 1500,
    bankTransfer: -1000,
    closingBalance: 0,
    bankTransferDate: '2026-01-08',
    items: [],
    validations: [],
    allValidationsPassed: true,
  },
  // Week 2: 銀行入金（売掛金 700 + 仮払金 1000 の複合仕訳）
  {
    sourceFileName: '2026-01-12.pdf',
    pageCount: 1,
    period: {
      periodKey: '2026-01-12..2026-01-18',
      startDate: '2026-01-12',
      endDate: '2026-01-18',
      startYear: 2026,
      endYear: 2026,
      crossesYearBoundary: false,
      rawPeriod: '1月12日(月)〜1月18日(日)',
    },
    openingBalance: 0,
    sales: 0,
    pastWeekEvents: 0,
    refundsAndExpenses: 0,
    payoutTotal: 0,
    cashReceived: 0,
    bankTransfer: 1700,
    closingBalance: 0,
    bankTransferDate: '2026-01-13',
    items: [],
    validations: [],
    allValidationsPassed: true,
  },
]

const { journal: detail } = buildUberPdfJournal(sampleStatements, {
  year: 2026,
  settings: { descriptionTag: '' },
})

const outDir = resolve('tests/fixtures')
mkdirSync(outDir, { recursive: true })

const jobs = [
  {
    file: 'yayoi_sample_shiftjis.csv',
    format: yayoiFormat,
    ctx: createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'taxable',
      useSubAccounts: true,
      accountAliases: { bankTransit: '未収金', sales: '売上高' },
      subAccounts: { receivable: 'Uber Eats' },
    }),
  },
  {
    file: 'freee_uber_sample_utf8bom.csv',
    format: freeeFormat,
    ctx: createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'taxable',
      bankAccountName: '楽天銀行',
      useSubAccounts: true,
      accountAliases: { sales: '売上高' },
      subAccounts: { receivable: 'Uber Eats' },
    }),
  },
  {
    file: 'moneyforward_sample_utf8bom.csv',
    format: moneyForwardFormat,
    ctx: createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'taxable',
      useSubAccounts: true,
      accountAliases: { sales: '売上高' },
      subAccounts: { receivable: 'Uber Eats' },
    }),
  },
  {
    file: 'KAI0000-Shiwake.csv',
    format: freewayFormat,
    ctx: createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'exempt',
      freewayCompanyCode: '0',
    }),
  },
]

for (const job of jobs) {
  const res = runExport(job.format, detail.entries, job.ctx)
  if (res.issues.length) {
    throw new Error(`Validation failed for ${job.file}: ${JSON.stringify(res.issues)}`)
  }
  writeFileSync(resolve(outDir, job.file), res.parts[0].bytes)
  console.log(`Generated ${job.file}: ${res.rows.length} rows, ${res.parts[0].bytes.byteLength} bytes (${res.encoding})`)
}
