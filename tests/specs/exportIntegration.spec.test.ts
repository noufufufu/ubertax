import { describe, expect, it } from 'vitest'
import { initialSoftwareExportSettings } from '../../src/app/storage/exportStorage.ts'
import { buildMonthTag, executeSoftwareExport } from '../../src/app/workflow/exportRunner.ts'
import { monthOfCustomJournalEntry, type CustomJournalEntry } from '../../src/domain/customJournal/index.ts'
import { buildDmcJournal } from '../../src/domain/dmc/index.ts'
import {
  buildAccountBalanceRows,
  buildMonthlyBalanceTrendRows,
  ChartOfAccounts,
  initialCommonLedgerSettings,
  Journal,
  mergedAccountEntries,
  posting,
  runPeriodBookkeeping,
  type LedgerBookSource,
} from '../../src/domain/ledger/index.ts'
import { buildRocketNowJournal } from '../../src/domain/rocketnow/index.ts'
import { buildUberPdfJournal } from '../../src/domain/uberPdf/index.ts'
import {
  createExportContext,
  defaultFreewayAccountCodes,
  exportFormats,
  freeeFormat,
  freewayFormat,
  moneyForwardFormat,
  runExport,
  yayoiFormat,
  type ExportTaxMode,
  type SimplifiedClass,
} from '../../src/export/index.ts'
import { loadSyntheticDataset } from './support/datasetLoader.ts'
import {
  buildLedgerActivities,
  type LedgerDatasetsFile,
} from './support/ledgerBuilder.ts'
import {
  buildDmcStatements,
  buildRocketNowStatements,
  buildUberStatements,
  type DmcSyntheticStatementSpec,
  type RocketNowSyntheticStatementSpec,
  type UberSyntheticWeekSpec,
} from './support/serviceBuilder.ts'

interface ExportDatasetsFile {
  year: number
  multiService: {
    uberWeeks: UberSyntheticWeekSpec[]
    dmcStatements: DmcSyntheticStatementSpec[]
    rocketNowStatements: RocketNowSyntheticStatementSpec[]
  }
  customEntries: CustomJournalEntry[]
  charEdgeCases: {
    safeTexts: string[]
    nonShiftJisText: string
  }
  largeVolumeCount: number
}

const fixture = loadSyntheticDataset<ExportDatasetsFile>('export_datasets.json')
const ledgerData = loadSyntheticDataset<LedgerDatasetsFile>('ledger_datasets.json')

describe('エクスポート・複数サービス統合仕様 (docs/activity別仕訳パターン仕様.md 第3部)', () => {
  it('E-MULTI-1: 3サービス統合・ランニング残高再計算・サービス別補助科目CSV出力', () => {
    const year = fixture.year
    const uberStmts = buildUberStatements(fixture.multiService.uberWeeks, 0)
    const dmcStmts = buildDmcStatements(fixture.multiService.dmcStatements)
    const rnStmts = buildRocketNowStatements(fixture.multiService.rocketNowStatements)

    const uber = buildUberPdfJournal(uberStmts, { year, useIntermediateAccount: true })
    const dmc = buildDmcJournal(dmcStmts, { year, useIntermediateAccount: true })
    const rn = buildRocketNowJournal(rnStmts, { year, useIntermediateAccount: true })

    const books: LedgerBookSource[] = [
      { openingBalances: uber.journal.openingBalances, journal: uber.journal },
      { openingBalances: dmc.journal.openingBalances, journal: dmc.journal },
      { openingBalances: rn.journal.openingBalances, journal: rn.journal },
    ]
    const chart = new ChartOfAccounts()

    const mergedRec = mergedAccountEntries(books, 'receivable', chart)
    const rows = buildAccountBalanceRows(books, chart, chart.accounts)
    const trends = buildMonthlyBalanceTrendRows(books, chart, chart.accounts)

    const totalSales =
      uber.journal.closingBalances.sales
      + dmc.journal.closingBalances.sales
      + rn.journal.closingBalances.sales
    expect(rows.find(r => r.id === 'sales')?.closing).toBe(totalSales)
    expect(trends.find(r => r.id === 'sales')?.months[3]).toBe(totalSales)
    expect(mergedRec[mergedRec.length - 1]?.balancesAfter.receivable).toBe(
      rows.find(r => r.id === 'receivable')?.closing,
    )

    const combinedEntries = [
      ...uber.journal.entries,
      ...dmc.journal.entries,
      ...rn.journal.entries,
    ].sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)

    for (const format of exportFormats) {
      const ctx = createExportContext({
        year,
        accounts: chart.accounts,
        excludeBank: true,
        taxMode: 'taxable',
        subAccountMode: format.id === 'freeway' ? 'none' : 'service',
        serviceTags: { uber: 'Uber', demaekan: '出前館', rocketnow: 'RocketNow' },
        accountAliases:
          format.id === 'yayoi'
            ? { bankTransit: '未収金', sales: '売上高' }
            : format.id === 'freeway'
              ? {}
              : { sales: '売上高' },
      })
      const res = runExport(format, combinedEntries, ctx)
      expect(res.issues, `${format.id} multi-service issues`).toEqual([])
      expect(res.warnings, `${format.id} multi-service warnings`).toEqual([])
      expect(res.rows.length).toBeGreaterThan(0)
    }
  })

  it('E-TAX-1: 免税・本則・簡易(1-6種)・空欄の全税区分モードで4ソフトCSV出力成功', () => {
    const year = fixture.year
    const dmcStmts = buildDmcStatements(fixture.multiService.dmcStatements)
    const { journal } = buildDmcJournal(dmcStmts, { year, useIntermediateAccount: true })

    const taxConfigs: Array<{ taxMode: ExportTaxMode; simplifiedClass?: SimplifiedClass }> = [
      { taxMode: 'exempt' },
      { taxMode: 'taxable' },
      { taxMode: 'blank' },
      ...(['1', '2', '3', '4', '5', '6'] as const).map(c => ({
        taxMode: 'simplified' as const,
        simplifiedClass: c,
      })),
    ]

    for (const cfg of taxConfigs) {
      for (const format of exportFormats) {
        const ctx = createExportContext({
          year,
          accounts: journal.accounts,
          excludeBank: true,
          taxMode: cfg.taxMode,
          simplifiedClass: cfg.simplifiedClass ?? '5',
          accountAliases:
            format.id === 'yayoi'
              ? { bankTransit: '未収金', sales: '売上高' }
              : format.id === 'freeway'
                ? {}
                : { sales: '売上高' },
        })
        const res = runExport(format, journal.entries, ctx)
        expect(res.issues, `${format.id} ${cfg.taxMode}-${cfg.simplifiedClass ?? ''}`).toEqual([])
        expect(res.warnings, `${format.id} ${cfg.taxMode}-${cfg.simplifiedClass ?? ''}`).toEqual([])
        expect(res.rows.length).toBeGreaterThan(0)
      }
    }
  })

  it('E-CUSTOM-1: 追加仕訳（10%・軽減8%・対象外）の日付順マージと4ソフトCSV出力', () => {
    const year = fixture.year
    const dmcStmts = buildDmcStatements(fixture.multiService.dmcStatements)
    const { journal } = buildDmcJournal(dmcStmts, { year, useIntermediateAccount: true })

    const extraAccounts = ['車両費', '消耗品費', '租税公課', '事業主借']
    const freewayCodes = {
      ...defaultFreewayAccountCodes,
      車両費: '8530',
      消耗品費: '8540',
      租税公課: '8550',
      事業主借: '4910',
    }

    for (const format of [yayoiFormat, freeeFormat, moneyForwardFormat, freewayFormat]) {
      const ctx = createExportContext({
        year,
        accounts: journal.accounts,
        excludeBank: true,
        taxMode: 'taxable',
        extraAllowedAccounts: extraAccounts,
        accountAliases:
          format.id === 'yayoi'
            ? { bankTransit: '未収金', sales: '売上高' }
            : format.id === 'freeway'
              ? {}
              : { sales: '売上高' },
        freewayAccountCodes: freewayCodes,
      })
      const res = runExport(format, journal.entries, ctx, fixture.customEntries)
      expect(res.issues, `${format.id} custom merge issues`).toEqual([])
      const unexpectedWarnings = res.warnings.filter(w => !w.message.includes('標準科目一覧にないため'))
      expect(unexpectedWarnings, `${format.id} custom merge warnings`).toEqual([])

      if (format.id === 'freee') {
        const supplyRow = res.rows.find(r => r.debitAccount === '消耗品費')
        expect(supplyRow?.debitTax).toBe('課対仕入8%（軽）')
        expect(supplyRow?.debitTaxAmount).toBe('80')
        const gasRow = res.rows.find(r => r.debitAccount === '車両費')
        expect(gasRow?.debitTax).toBe('課対仕入10%')
        expect(gasRow?.debitTaxAmount).toBe('300')
      }
      if (format.id === 'yayoi') {
        expect(res.rows.find(r => r.debitAccount === '消耗品費')?.debitTax).toBe('課対仕入込軽8%')
      }
      if (format.id === 'moneyforward') {
        expect(res.rows.find(r => r.debitAccount === '消耗品費')?.debitTax).toBe('課仕 8%（軽減）')
      }
    }
  })

  it('E-CHAR-1: 波ダッシュ・記号・カンマ・引用符・改行を無害化し、Shift-JIS非対応絵文字を検知する', () => {
    const year = fixture.year
    const chart = new ChartOfAccounts()
    const safeJournal = new Journal({
      year,
      chart,
      settings: initialCommonLedgerSettings({ descriptionTag: '' }),
      openingBalances: chart.createZeroBalances(),
      issues: [],
    })

    fixture.charEdgeCases.safeTexts.forEach((text, idx) => {
      safeJournal.transfer({ date: `${year}-05-0${idx + 1}` }, text, 'receivable', 'sales', 1000n)
    })

    for (const format of exportFormats) {
      const ctx = createExportContext({
        year,
        accounts: chart.accounts,
        excludeBank: true,
        accountAliases: format.id === 'freeway' ? {} : { sales: '売上高' },
      })
      const res = runExport(format, safeJournal.entries, ctx)
      expect(res.issues, `${format.id} safe char issues`).toEqual([])
      expect(res.parts[0].bytes.byteLength).toBeGreaterThan(0)
      if (format.encoding === 'shift-jis') {
        expect(res.parts[0].bytes.includes(0x3f)).toBe(false)
      }
    }

    const badJournal = new Journal({
      year,
      chart,
      settings: initialCommonLedgerSettings({ descriptionTag: '' }),
      openingBalances: chart.createZeroBalances(),
      issues: [],
    })
    badJournal.transfer({ date: `${year}-05-10` }, fixture.charEdgeCases.nonShiftJisText, 'receivable', 'sales', 1000n)

    for (const format of [yayoiFormat, freewayFormat]) {
      const ctx = createExportContext({ year, accounts: chart.accounts, excludeBank: true })
      const res = runExport(format, badJournal.entries, ctx)
      expect(res.issues.length, `${format.id} should reject emoji`).toBeGreaterThan(0)
    }
  })

  it('E-SPLIT-1: やよい(1,000行)とマネーフォワード(10,000行)のファイル分割時にヘッダと伝票境界を守る', () => {
    const year = fixture.year
    const chart = new ChartOfAccounts()
    const journal = new Journal({
      year,
      chart,
      settings: initialCommonLedgerSettings({ descriptionTag: '' }),
      openingBalances: chart.createZeroBalances(),
      issues: [],
    })

    for (let i = 0; i < fixture.largeVolumeCount; i++) {
      const month = String((i % 12) + 1).padStart(2, '0')
      const day = String((i % 28) + 1).padStart(2, '0')
      journal.post(
        { date: `${year}-${month}-${day}` },
        `複合仕訳-${i + 1}`,
        [posting('bankTransit', 1000n)],
        [posting('receivable', 700n), posting('advance', 300n)],
      )
    }

    const yayoiCtx = createExportContext({
      year,
      accounts: chart.accounts,
      excludeBank: true,
      accountAliases: { bankTransit: '未収金', sales: '売上高' },
    })
    const yayoiRes = runExport(yayoiFormat, journal.entries, yayoiCtx)
    expect(yayoiRes.issues).toEqual([])
    expect(yayoiRes.parts.length).toBeGreaterThanOrEqual(2)
    for (const part of yayoiRes.parts) {
      expect(part.rows.length).toBeLessThanOrEqual(1000)
      expect(part.rows[0].flag).toBe('2110')
      expect(part.rows[part.rows.length - 1].flag).toBe('2101')
    }

    // マネーフォワード（10,000行上限）の分割テスト（5,100複合仕訳 = 10,200行）
    const mfJournal = new Journal({
      year,
      chart,
      settings: initialCommonLedgerSettings({ descriptionTag: '' }),
      openingBalances: chart.createZeroBalances(),
      issues: [],
    })
    for (let i = 0; i < 5100; i++) {
      const month = String((i % 12) + 1).padStart(2, '0')
      const day = String((i % 28) + 1).padStart(2, '0')
      mfJournal.post(
        { date: `${year}-${month}-${day}` },
        `MF分割-${i + 1}`,
        [posting('bankTransit', 1000n)],
        [posting('receivable', 700n), posting('advance', 300n)],
      )
    }
    const mfCtx = createExportContext({
      year,
      accounts: chart.accounts,
      excludeBank: true,
      accountAliases: { sales: '売上高' },
    })
    const mfRes = runExport(moneyForwardFormat, mfJournal.entries, mfCtx)
    expect(mfRes.issues).toEqual([])
    expect(mfRes.parts).toHaveLength(2)
    for (const part of mfRes.parts) {
      expect(part.rows.length).toBeLessThanOrEqual(10000)
      expect(part.csv.startsWith('\uFEFF取引No,') || part.csv.startsWith('取引No,')).toBe(true)
    }
    const part1LastTx = mfRes.parts[0].rows[mfRes.parts[0].rows.length - 1].transactionNo
    const part2FirstTx = mfRes.parts[1].rows[0].transactionNo
    expect(part1LastTx).not.toBe(part2FirstTx)
  })

  it('本番 executeSoftwareExport: 家計口座(事業主貸/事業主借・店主貸/店主借)は除外されずフリーウェイ科目コード3180/7320で出力される', () => {
    const c = ledgerData.cases.find(x => x.id === 'household-bank-accounts-split')!
    const { activities, oracle } = buildLedgerActivities(c.periods, c.year, c.openingBalances)

    for (const [inName, outName] of [
      ['事業主貸', '事業主借'],
      ['店主貸', '店主借'],
    ] as const) {
      const householdCommon = initialCommonLedgerSettings({
        descriptionTag: '',
        accountNames: { bankIn: inName, bankOut: outName },
      })
      const household = runPeriodBookkeeping(
        {
          year: c.year,
          settings: householdCommon,
          defaultDescriptionTag: '',
          openingBalances: oracle.openingBalances,
        },
        () => ({ activities, issues: [] }),
        { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount: false } },
      )
      expect(household.journal.closingBalances.bankIn, `${inName} balance should be positive`).toBe(12000n)
      expect(household.journal.closingBalances.bankOut, `${outName} balance should be positive`).toBe(3000n)

      const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
      for (const format of exportFormats) {
        const settings = initialSoftwareExportSettings(format.id)
        const res = executeSoftwareExport({
          year: c.year,
          months,
          format,
          entries: household.journal.entries,
          common: householdCommon,
          settings,
        })
        expect(res.issues, `${format.id} (${inName}) household executeSoftwareExport issues`).toEqual([])
        expect(res.excludedEntryCount, `${format.id} (${inName}) should NOT exclude owner accounts`).toBe(0)

        if (format.id === 'freeway') {
          const ownerInRow = res.rows.find(r => r.debitName === inName)
          const ownerOutRow = res.rows.find(r => r.creditName === outName)
          expect(ownerInRow?.debitCode).toBe('3180')
          expect(ownerOutRow?.creditCode).toBe('7320')
        }
      }
    }

    // 通常口座（普通預金）＋中間科目OFFでは銀行仕訳が除外される
    const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    const normalCommon = initialCommonLedgerSettings({ descriptionTag: '' })
    const normal = runPeriodBookkeeping(
      {
        year: c.year,
        settings: normalCommon,
        defaultDescriptionTag: '',
        openingBalances: oracle.openingBalances,
      },
      () => ({ activities, issues: [] }),
      { offsetMode: 'period', omissions: { cashSale: false, useIntermediateAccount: false } },
    )
    const normalRes = executeSoftwareExport({
      year: c.year,
      months,
      format: yayoiFormat,
      entries: normal.journal.entries,
      common: normalCommon,
      settings: initialSoftwareExportSettings('yayoi'),
    })
    expect(normalRes.excludedEntryCount).toBeGreaterThan(0)
  })

  it('部分月エクスポート: 月跨ぎ日曜丸め週と追加仕訳が月別に漏れ・重複なく分割書き出しされる', () => {
    const year = 2025
    const uberStmts = buildUberStatements(
      [
        {
          startDate: '2025-08-25',
          endDate: '2025-09-01',
          events: [{ kind: 'delivery', date: '2025-08-30', sales: 12000 }],
        },
        {
          startDate: '2025-09-01',
          endDate: '2025-09-08',
          events: [
            { kind: 'bankTransfer', date: '2025-09-02', amount: 12000 },
            { kind: 'delivery', date: '2025-09-05', sales: 15000 },
          ],
        },
      ],
      0,
    )
    const { journal } = buildUberPdfJournal(uberStmts, { year, useIntermediateAccount: true })
    const customAll: CustomJournalEntry[] = [
      {
        id: 'cj-aug',
        sheetId: 'default',
        date: '2025-08-20',
        debitAccount: '車両費',
        debitSubAccount: '',
        creditAccount: '事業主借',
        creditSubAccount: '',
        amount: 2200,
        description: '8月給油',
        debitTax: 'taxable_purchase_10',
        creditTax: 'exempt',
      },
      {
        id: 'cj-sep',
        sheetId: 'default',
        date: '2025-09-10',
        debitAccount: '消耗品費',
        debitSubAccount: '',
        creditAccount: '事業主借',
        creditSubAccount: '',
        amount: 1100,
        description: '9月備品',
        debitTax: 'taxable_purchase_10',
        creditTax: 'exempt',
      },
    ]

    const common = initialCommonLedgerSettings({ taxMode: 'taxable' })
    const settings = initialSoftwareExportSettings('freee')

    const augRes = executeSoftwareExport({
      year,
      months: [8],
      format: freeeFormat,
      entries: journal.entriesForMonths([8]),
      customEntries: customAll.filter(e => monthOfCustomJournalEntry(e) === 8),
      common,
      settings,
    })
    const sepRes = executeSoftwareExport({
      year,
      months: [9],
      format: freeeFormat,
      entries: journal.entriesForMonths([9]),
      customEntries: customAll.filter(e => monthOfCustomJournalEntry(e) === 9),
      common,
      settings,
    })
    const bothRes = executeSoftwareExport({
      year,
      months: [8, 9],
      format: freeeFormat,
      entries: journal.entriesForMonths([8, 9]),
      customEntries: customAll,
      common,
      settings,
    })

    expect(buildMonthTag([9, 8])).toBe('08-09')
    expect(augRes.issues).toEqual([])
    expect(sepRes.issues).toEqual([])
    expect(augRes.parts[0].filename).toBe('ubertax-2025-08-freee.csv')
    expect(sepRes.parts[0].filename).toBe('ubertax-2025-09-freee.csv')
    // 8月分 + 9月分 の総行数が 8-9月一括書き出しの総行数と完全一致（漏れ・二重出力なし）
    expect(augRes.rows.length + sepRes.rows.length).toBe(bothRes.rows.length)
  })
})
