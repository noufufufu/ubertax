import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  createExportContext,
  encodeCsvBytes,
  exportFormats,
  formatFreewayFilename,
  freeeFormat,
  freewayFormat,
  moneyForwardFormat,
  runExport,
  validateExportRows,
  yayoiFormat,
} from '../src/export/index.ts'
import { buildUberPdfJournal, type UberWeeklyStatement } from '../src/domain/uberPdf/index.ts'

describe('export formats and declarative validation', () => {
  // 複合仕訳（銀行入金で売掛金＋仮払金を同時回収）を含む週明細データ
  const statements: UberWeeklyStatement[] = [
    {
      sourceFileName: 'w1.pdf',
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
      sales: 1000,
      pastWeekEvents: 0,
      refundsAndExpenses: 0,
      payoutTotal: 1000,
      cashReceived: 400,
      bankTransfer: -700,
      closingBalance: 0,
      bankTransferDate: '2026-01-06',
      items: [],
      validations: [],
      allValidationsPassed: true,
    },
    {
      sourceFileName: 'w2.pdf',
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
      bankTransfer: 1300,
      closingBalance: 0,
      bankTransferDate: '2026-01-13',
      items: [],
      validations: [],
      allValidationsPassed: true,
    },
  ]

  const { journal: detail } = buildUberPdfJournal(statements, { year: 2026, settings: { descriptionTag: '' } })

  it('exports valid intermediate JSON, CSV, and encoded bytes across all 4 formats', () => {
    const ctx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
    })

    for (const format of exportFormats) {
      const result = runExport(format, detail.entries, ctx)
      expect(result.issues).toEqual([])
      expect(result.excludedEntryCount).toBe(0)
      expect(result.rows.length).toBeGreaterThan(detail.entries.length) // compound entry expanded
      expect(result.parts).toHaveLength(1)
      expect(result.parts[0].bytes.byteLength).toBeGreaterThan(0)
    }

    // 1. Yayoi: 25 cols, no header, 2110/2101 compound flags, '0' on empty side, Shift-JIS roundtrip
    const yayoi = runExport(yayoiFormat, detail.entries, ctx)
    expect(yayoiFormat.columns).toHaveLength(25)
    expect(yayoi.rows.some(r => r.flag === '2110')).toBe(true)
    const yayoiLastCompound = yayoi.rows.find(r => r.flag === '2101')!
    expect(yayoiLastCompound.debitAccount).toBe('')
    expect(yayoiLastCompound.debitAmount).toBe('0') // 弥生仕様: 空側も金額は '0' 必須
    expect(yayoi.rows[0].date).toBe('2026/01/06')
    expect(new TextDecoder('shift_jis').decode(yayoi.parts[0].bytes)).toBe(yayoi.csv.replace(/〜/g, '～'))

    // 2. freee: exact 33-column official template header match, [明細行], YYYY/MM/DD, taxAmount='0'
    const freee = runExport(freeeFormat, detail.entries, ctx)
    const samplePath = resolve('tests', 'fixtures', 'freee_import_template_utf8.csv')
    const sampleHeader = readFileSync(samplePath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0]
    const exportedFreeeHeader = freee.csv.split('\r\n')[0]
    expect(exportedFreeeHeader).toBe(sampleHeader)
    expect(freee.rows[0].rowType).toBe('[明細行]')
    expect(freee.rows[0].date).toBe('2026/01/06')
    expect(freee.rows[0].debitTaxAmount).toBe('0')

    // 3. MoneyForward: full 27 cols (A..AA) including invoice columns
    const mf = runExport(moneyForwardFormat, detail.entries, ctx)
    expect(moneyForwardFormat.columns).toHaveLength(27)
    const mfHeaders = mf.csv.split('\r\n')[0].split(',')
    expect(mfHeaders[7]).toBe('借方インボイス')
    expect(mfHeaders[15]).toBe('貸方インボイス')
    expect(mfHeaders[19]).toBe('仕訳メモ')
    expect(mfHeaders[26]).toBe('最終更新者')

    // 4. Freeway Keiri Lite: 17 cols (A..Q), KAI0000-Shiwake.csv, wareki YYMMDD, shokuchi split, Shift-JIS
    const freeway = runExport(freewayFormat, detail.entries, ctx)
    expect(freewayFormat.columns).toHaveLength(17)
    expect(freeway.parts[0].filename).toBe('KAI0000-Shiwake.csv')
    expect(freeway.rows[0].slipNo).toBe('0')
    expect(freeway.rows[0].date).toBe('380106') // 2026 - 1988 = 38
    expect(freeway.rows[0].billDueDate).toBe('0')
    expect(freeway.rows[0].deductionCode).toBe('')
    expect(freeway.rows.some(r => r.creditCode === '000' || r.debitCode === '000')).toBe(true)
    expect(new TextDecoder('shift_jis').decode(freeway.parts[0].bytes)).toBe(freeway.csv.replace(/〜/g, '～'))
  })

  it('formats Freeway filenames according to company code length rules', () => {
    expect(formatFreewayFilename('0')).toBe('KAI0000-Shiwake.csv')
    expect(formatFreewayFilename('3')).toBe('KAI0003-Shiwake.csv')
    expect(formatFreewayFilename('12345')).toBe('KAI-0000012345-Shiwake.csv')
  })

  it('splits files at maxRowsPerFile without breaking compound entries', () => {
    const ctx = createExportContext({ year: 2026, accounts: detail.accounts, excludeBank: false })
    // Force a tiny limit of 2 rows per file on Yayoi
    const tinyYayoi = { ...yayoiFormat, maxRowsPerFile: 2 }
    const result = runExport(tinyYayoi, detail.entries, ctx)
    expect(result.issues).toEqual([])
    expect(result.parts.length).toBeGreaterThan(1)
    for (const part of result.parts) {
      // Every split part itself must pass Yayoi flag sequence & balance validation!
      expect(validateExportRows(yayoiFormat, part.rows, ctx)).toEqual([])
    }
  })

  it('excludes bank journal entries when excludeBank is true', () => {
    const ctx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: true,
    })
    const result = runExport(moneyForwardFormat, detail.entries, ctx)
    expect(result.issues).toEqual([])
    expect(result.excludedEntryCount).toBe(2)
    expect(result.rows.every(r => r.debitAccount !== '普通預金' && r.creditAccount !== '普通預金')).toBe(true)
  })

  it('detects format-specific single-field and cross-row validation violations', () => {
    const ctx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
    })

    // Yayoi: comma forbidden + unclosed compound flag + out-of-year date
    const brokenYayoi = runExport(yayoiFormat, detail.entries.slice(0, 1), ctx).rows
    brokenYayoi[0].flag = '2110'
    brokenYayoi[0].date = '2025/12/31'
    brokenYayoi[0].description = '不正,カンマ'
    const yayoiIssues = validateExportRows(yayoiFormat, brokenYayoi, ctx)
    expect(yayoiIssues.some(i => i.field === 'date')).toBe(true)
    expect(yayoiIssues.some(i => i.field === 'flag')).toBe(true)
    expect(yayoiIssues.some(i => i.field === 'description')).toBe(true)

    // MoneyForward: double-quote forbidden + unbalanced slip
    const brokenMf = runExport(moneyForwardFormat, detail.entries.slice(0, 1), ctx).rows
    brokenMf[0].description = '不正"引用符'
    brokenMf[0].creditAmount = '999999'
    const mfIssues = validateExportRows(moneyForwardFormat, brokenMf, ctx)
    expect(mfIssues.some(i => i.field === 'description')).toBe(true)
    expect(mfIssues.some(i => i.message.includes('一致しません'))).toBe(true)

    // Freeway: invalid 4-digit code + unbalanced shokuchi
    const brokenFreeway = runExport(freewayFormat, detail.entries.slice(0, 1), ctx).rows
    brokenFreeway[0].debitCode = '000'
    brokenFreeway[0].creditCode = '12'
    const fwIssues = validateExportRows(freewayFormat, brokenFreeway, ctx)
    expect(fwIssues.some(i => i.field === 'creditCode')).toBe(true)
    expect(fwIssues.some(i => i.message.includes('諸口'))).toBe(true)
  })

  it('encodes UTF-8 BOM and Shift-JIS cleanly', () => {
    const sample = '普通預金,売掛金,配達報酬'
    const utf8Bytes = encodeCsvBytes(sample, 'utf-8-bom')
    expect(utf8Bytes[0]).toBe(0xef)
    expect(utf8Bytes[1]).toBe(0xbb)
    expect(utf8Bytes[2]).toBe(0xbf)
    expect(new TextDecoder('utf-8').decode(utf8Bytes.slice(3))).toBe(sample)

    const sjisBytes = encodeCsvBytes(sample, 'shift-jis')
    expect(new TextDecoder('shift_jis').decode(sjisBytes)).toBe(sample)
  })

  it('applies tax modes, subAccounts, bankAccountName, aliases, and warnings per software', () => {
    // Yayoi simplified class 5 + alias + subAccount
    const yayoiCtx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'simplified',
      simplifiedClass: '5',
      useSubAccounts: true,
      accountAliases: { sales: '配達売上' },
      subAccounts: { receivable: 'Uber Eats' },
    })
    const yayoi = runExport(yayoiFormat, detail.entries, yayoiCtx)
    expect(yayoi.issues).toEqual([])
    const salesRow = yayoi.rows.find(r => r.creditAccount === '配達売上')!
    expect(salesRow).toBeDefined()
    expect(salesRow.debitSubAccount).toBe('Uber Eats')
    expect(salesRow.debitTax).toBe('対象外')
    expect(salesRow.creditTax).toBe('課税売上込五10%')
    // '配達売上' is not in Yayoi standardAccounts -> triggers warning (not hard error)
    expect(yayoi.warnings.some(w => w.message.includes('配達売上'))).toBe(true)

    // freee taxable 10% calculates inclusive tax amount + warns when bankAccountName is missing
    const freeeWarnCtx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'taxable',
      accountAliases: { sales: '売上高' },
    })
    const freeeWarn = runExport(freeeFormat, detail.entries, freeeWarnCtx)
    expect(freeeWarn.issues).toEqual([])
    expect(freeeWarn.warnings.some(w => w.message.includes('銀行口座名'))).toBe(true)

    // freee with bankAccountName resolves warning and outputs bank subAccount even when useSubAccounts is false
    const freeeOkCtx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'taxable',
      bankAccountName: '楽天銀行',
      accountAliases: { sales: '売上高' },
    })
    const freee = runExport(freeeFormat, detail.entries, freeeOkCtx)
    expect(freee.issues).toEqual([])
    expect(freee.warnings).toEqual([])
    const freeeSalesRow = freee.rows.find(r => r.creditAccount === '売上高')!
    expect(freeeSalesRow).toBeDefined()
    expect(freeeSalesRow.creditTax).toBe('課税売上10%')
    expect(freeeSalesRow.creditTaxAmount).toBe(String(Math.floor(1000 * 10 / 110)))
    const bankRow = freee.rows.find(r => r.debitAccount === '普通預金')!
    expect(bankRow.debitSubAccount).toBe('楽天銀行')

    // MoneyForward simplified class 5
    const mfCtx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'simplified',
      simplifiedClass: '5',
      accountAliases: { sales: '売上高' },
    })
    const mf = runExport(moneyForwardFormat, detail.entries, mfCtx)
    expect(mf.issues).toEqual([])
    expect(mf.warnings).toEqual([])
    const mfSalesRow = mf.rows.find(r => r.creditAccount === '売上高')!
    expect(mfSalesRow.debitTax).toBe('対象外')
    expect(mfSalesRow.creditTax).toBe('課売 10% 五種')
  })

  it('supports service-tag subAccounts, description tag toggle, and Yayoi service color tags', () => {
    const yayoiCtx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'exempt',
      subAccountMode: 'service',
      serviceTags: { uber: 'Uber' },
      includeServiceTagInDescription: true,
      yayoiServiceTags: { uber: '2', demaekan: '1' },
      accountAliases: { bankTransit: '未収金', sales: '売上' },
    })
    const yayoi = runExport(yayoiFormat, detail.entries, yayoiCtx)
    expect(yayoi.issues).toEqual([])
    const salesRow = yayoi.rows.find(r => r.creditAccount === '売上')!
    expect(salesRow).toBeDefined()
    expect(salesRow.debitSubAccount).toBe('Uber')
    expect(salesRow.creditSubAccount).toBe('Uber')
    expect(salesRow.description.startsWith('[Uber] ')).toBe(true)
    expect(salesRow.tag1).toBe('2')
    // 現金科目は補助科目を付けない
    const cashRow = yayoi.rows.find(r => r.debitAccount === '現金')!
    expect(cashRow.debitSubAccount).toBe('')
    expect(cashRow.creditSubAccount).toBe('Uber')

    // freee with includeServiceTagInDescription: false omits [Uber] prefix while keeping service subAccount
    const freeeCtx = createExportContext({
      year: 2026,
      accounts: detail.accounts,
      excludeBank: false,
      taxMode: 'exempt',
      bankAccountName: '楽天銀行',
      subAccountMode: 'service',
      serviceTags: { uber: 'Uber' },
      includeServiceTagInDescription: false,
      accountAliases: { sales: '売上高' },
    })
    const freee = runExport(freeeFormat, detail.entries, freeeCtx)
    expect(freee.issues).toEqual([])
    const freeeSalesRow = freee.rows.find(r => r.creditAccount === '売上高')!
    expect(freeeSalesRow.debitSubAccount).toBe('Uber')
    expect(freeeSalesRow.creditSubAccount).toBe('Uber')
    expect(freeeSalesRow.description.startsWith('[Uber]')).toBe(false)
    // 普通預金は銀行口座名が優先され、サービスタグで上書きされない
    const bankRow = freee.rows.find(r => r.debitAccount === '普通預金')!
    expect(bankRow.debitSubAccount).toBe('楽天銀行')
  })

  it('verifies generated sample CSV files under tests/fixtures match expected encodings and column counts', () => {
    const yayoiBuf = readFileSync(resolve('tests/fixtures/yayoi_sample_shiftjis.csv'))
    const yayoiLines = new TextDecoder('shift_jis').decode(yayoiBuf).split('\r\n')
    expect(yayoiLines[0].split(',')).toHaveLength(25)

    const freeeBuf = readFileSync(resolve('tests/fixtures/freee_uber_sample_utf8bom.csv'))
    expect([freeeBuf[0], freeeBuf[1], freeeBuf[2]]).toEqual([0xef, 0xbb, 0xbf])
    const freeeLines = new TextDecoder('utf-8').decode(freeeBuf.subarray(3)).split('\r\n')
    expect(freeeLines[0].split(',')).toHaveLength(33)

    const mfBuf = readFileSync(resolve('tests/fixtures/moneyforward_sample_utf8bom.csv'))
    expect([mfBuf[0], mfBuf[1], mfBuf[2]]).toEqual([0xef, 0xbb, 0xbf])
    const mfLines = new TextDecoder('utf-8').decode(mfBuf.subarray(3)).split('\r\n')
    expect(mfLines[0].split(',')).toHaveLength(27)

    const fwBuf = readFileSync(resolve('tests/fixtures/KAI0000-Shiwake.csv'))
    const fwLines = new TextDecoder('shift_jis').decode(fwBuf).split('\r\n')
    expect(fwLines[0].split(',')).toHaveLength(17)
  })
})
