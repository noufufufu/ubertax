import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'
import { buildDmcJournal, parseDmcNumber, parseDmcPeriod } from '../../src/domain/dmc/index.ts'
import type { DmcPaymentStatement } from '../../src/domain/dmc/types.ts'
import { buildRocketNowJournal, buildRocketNowPeriodKey, parseRocketNowText } from '../../src/domain/rocketnow/index.ts'
import { buildUberPdfJournal } from '../../src/domain/uberPdf/index.ts'
import { buildRocketNowServiceData } from '../../src/app/services/rocketnow.ts'
import { buildUberServiceData } from '../../src/app/services/uber.ts'
import { initialServiceYearSettings } from '../../src/app/storage/yearsStorage.ts'
import { initialCommonLedgerSettings } from '../../src/domain/ledger/index.ts'
import { createExportContext, defaultFreewayAccountCodes, getExportFormat, runExport } from '../../src/export/index.ts'
import { resolveSampleDir } from '../../scripts/sample-config.mjs'
import { buildUberCsvBookkeeping, parseUberPaymentCsv } from './uberCsvDomain.ts'
import { loadUberPdfStatementsFromDir } from './uberPdfFixtureLoader.ts'

interface FixtureManifest {
  uberCsv?: Record<string, string>
  uberPdf?: Record<string, string>
  dmcPdf: Record<string, { notifications?: string; deliveries?: string; rawPdfDir?: string }>
  ledger: Record<string, Record<string, string>>
}

const sampleDir = resolveSampleDir()
const manifestPath = sampleDir ? resolve(sampleDir, 'fixture-manifest.json') : null
const manifest: FixtureManifest | null = manifestPath && existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : null

function readFixtureCsv(relPath: string): string {
  const raw = readFileSync(resolve(sampleDir!, relPath), 'utf8')
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

function parseYen(raw: string | undefined): number {
  return Number(String(raw ?? '0').replace(/[￥,¥\s]/g, '')) || 0
}

function readLedgerMonthlyCredits(relPath: string): { byMonth: Map<number, bigint>; total: bigint } {
  const parsed = Papa.parse<Record<string, string>>(readFixtureCsv(relPath), {
    header: true,
    skipEmptyLines: true,
  })
  const byMonth = new Map<number, bigint>()
  let total = 0n
  for (const row of parsed.data) {
    const summary = (row['摘要'] ?? '').trim()
    const m = summary.match(/※\s*(\d+)\s*月\s*計\s*※/)
    if (m) {
      const month = Number(m[1])
      const credit = BigInt(parseDmcNumber(row['貸方']))
      byMonth.set(month, credit)
      total += credit
    }
  }
  return { byMonth, total }
}

function readGeneralLedgerFixture(relPath: string): {
  openingBalance: bigint
  byMonth: Map<number, { debit: bigint; credit: bigint }>
  totalDebit: bigint
  totalCredit: bigint
  closingBalance: bigint
} {
  const parsed = Papa.parse<Record<string, string>>(readFixtureCsv(relPath), {
    header: true,
    skipEmptyLines: true,
  })
  let openingBalance = 0n
  const byMonth = new Map<number, { debit: bigint; credit: bigint }>()
  let totalDebit = 0n
  let totalCredit = 0n
  let closingBalance = 0n

  for (const row of parsed.data) {
    const summary = (row['摘要'] ?? '').trim()
    const rawBal = (row['残高'] ?? '').trim()
    const hasBal = rawBal !== ''
    const bal = hasBal ? BigInt(parseDmcNumber(rawBal)) : 0n
    const compactSummary = summary.replace(/\s+/g, '')

    if (compactSummary.includes('前期') && compactSummary.includes('繰越') && hasBal) {
      openingBalance = bal
      closingBalance = bal
      continue
    }

    const m = summary.match(/※\s*(\d+)\s*月\s*計\s*※/)
    if (m) {
      const month = Number(m[1])
      const debit = BigInt(parseDmcNumber(row['借方']))
      const credit = BigInt(parseDmcNumber(row['貸方']))
      byMonth.set(month, { debit, credit })
      totalDebit += debit
      totalCredit += credit
    } else if (hasBal && !compactSummary.includes('合計')) {
      closingBalance = bal
    }
  }

  return { openingBalance, byMonth, totalDebit, totalCredit, closingBalance }
}

function loadDmcStatementsFromCsv(relPath: string): DmcPaymentStatement[] {
  const parsed = Papa.parse<Record<string, string>>(readFixtureCsv(relPath), {
    header: true,
    skipEmptyLines: true,
  })
  const byPeriod = new Map<string, DmcPaymentStatement>()

  for (const row of parsed.data) {
    const periodKey = (row['期間'] ?? '').trim()
    const item = (row['品名'] ?? '').trim()
    if (!periodKey || !item) continue
    if (!byPeriod.has(periodKey)) {
      byPeriod.set(periodKey, {
        sourceFileName: `${periodKey}.pdf`,
        pageCount: 2,
        statementDate: '',
        period: parseDmcPeriod('', `${periodKey}.pdf`),
        regularReward: 0,
        baseReward: 0,
        baseRewardCount: 0,
        boostReward: 0,
        itemCompensation: 0,
        itemCompensationCount: 0,
        campaignReward: 0,
        cashOffset: 0,
        adjustmentTotal: 0,
        rewardOffsetAdjustment: 0,
        seizureAdjustment: 0,
        otherAdjustment: 0,
        transferFee: 0,
        transferFeeCount: 0,
        subtotal: 0,
        consumptionTax: 0,
        nonTaxableSubtotal: 0,
        totalPayout: 0,
        cashCollectedTotal: 0,
        cashDepositBalance: 0,
        deliveries: [],
        transformed: null,
        validations: [],
        allValidationsPassed: true,
        score: 100,
      })
    }
    const stmt = byPeriod.get(periodKey)!
    const qty = parseDmcNumber(row['数量'])
    const amt = parseDmcNumber(row['金額'])
    if (item.startsWith('通常報酬額')) stmt.regularReward = amt
    else if (item.startsWith('【内訳】基本報酬')) {
      stmt.baseReward = amt
      stmt.baseRewardCount = qty
    } else if (item.startsWith('【内訳】ブースト報酬')) stmt.boostReward = amt
    else if (item.startsWith('商品代金補填料')) {
      stmt.itemCompensation = amt
      stmt.itemCompensationCount = qty
    } else if (item.startsWith('キャンペーン報酬')) stmt.campaignReward = amt
    else if (item.startsWith('報酬のうち現金代引で相殺した金額')) stmt.cashOffset = amt
    else if (item.startsWith('修正調整分')) stmt.adjustmentTotal = amt
    else if (item.startsWith('【内訳】代引金_未納')) stmt.rewardOffsetAdjustment = amt
    else if (item.startsWith('【内訳】税金等差押分')) stmt.seizureAdjustment = amt
    else if (item.startsWith('【内訳】その他修正調整分')) stmt.otherAdjustment = amt
    else if (item.startsWith('振込手数料')) {
      stmt.transferFee = amt
      stmt.transferFeeCount = qty
    } else if (item.startsWith('小計')) stmt.subtotal = amt
    else if (item.startsWith('消費税')) stmt.consumptionTax = amt
    else if (item.startsWith('対象外')) stmt.nonTaxableSubtotal = amt
    else if (item.startsWith('合計')) stmt.totalPayout = amt
  }

  return [...byPeriod.values()]
}

describe.skipIf(!manifest)('External sample fixtures verification', () => {
  const dmcYears = Object.keys(manifest?.dmcPdf ?? {}).sort()

  for (const yearStr of dmcYears) {
    const year = Number(yearStr)
    const dmcEntry = manifest!.dmcPdf[yearStr]
    const ledgerFiles = manifest!.ledger[yearStr] ?? {}
    const dmcSalesLedgerPath = ledgerFiles['売上高-DMC.csv']

    if (dmcEntry.notifications) {
      it(`DMC ${year}: matches deliveries, ledger sales, omitted mode, and 4 accounting exports`, () => {
        const notifications = Papa.parse<Record<string, string>>(readFixtureCsv(dmcEntry.notifications!), {
          header: true,
          skipEmptyLines: true,
        }).data

        if (dmcEntry.deliveries) {
          const deliveries = Papa.parse<Record<string, string>>(readFixtureCsv(dmcEntry.deliveries), {
            header: true,
            skipEmptyLines: true,
          }).data
          const notifNormalByPeriod = new Map<string, number>()
          for (const row of notifications) {
            if (row['品名'] === '通常報酬額①') {
              notifNormalByPeriod.set(row['期間'], parseYen(row['金額']))
            }
          }
          const delivNormalByPeriod = new Map<string, number>()
          for (const row of deliveries) {
            const period = row['期間']
            delivNormalByPeriod.set(period, (delivNormalByPeriod.get(period) ?? 0) + parseYen(row['通常報酬額']))
          }
          expect(notifNormalByPeriod.size).toBeGreaterThan(0)
          for (const [period, expectedNormal] of notifNormalByPeriod) {
            expect(delivNormalByPeriod.get(period), `DMC ${period} normal reward`).toBe(expectedNormal)
          }
        }

        const statements = loadDmcStatementsFromCsv(dmcEntry.notifications!)
        expect(statements.length).toBeGreaterThan(0)

        const standard = buildDmcJournal(statements, { year, dmcSettings: { omitCashOffsetAsCashSale: false } })
        expect(standard.journal.issues).toEqual([])
        expect(standard.journal.closingBalances.depositsHeld).toBe(0n)

        if (dmcSalesLedgerPath) {
          const expectedSales = readLedgerMonthlyCredits(dmcSalesLedgerPath)
          expect(standard.journal.closingBalances.sales).toBe(expectedSales.total)
          for (const [month, expectedMonthSales] of expectedSales.byMonth) {
            let actualMonthSales = 0n
            for (const entry of standard.journal.entriesForMonths([month])) {
              for (const line of entry.credit) {
                if (line.account === 'sales') actualMonthSales += line.amount
              }
            }
            expect(actualMonthSales, `DMC ${year}-${month} sales`).toBe(expectedMonthSales)
          }
        }

        const omitted = buildDmcJournal(statements, { year, dmcSettings: { omitCashOffsetAsCashSale: true } })
        expect(omitted.journal.closingBalances).toEqual(standard.journal.closingBalances)
        expect(omitted.journal.entries.length).toBeLessThanOrEqual(standard.journal.entries.length)
        const usesDepositsHeld = omitted.journal.entries.some(
          e => e.debit.some(l => l.account === 'depositsHeld') || e.credit.some(l => l.account === 'depositsHeld'),
        )
        expect(usesDepositsHeld).toBe(false)

        const dmcCashLedgerPath = ledgerFiles['現金-DMC.csv']
        if (dmcCashLedgerPath) {
          const lCash = readGeneralLedgerFixture(dmcCashLedgerPath)
          expect(omitted.journal.closingBalances.cash).toBe(lCash.totalDebit)
        }
        const dmcRecLedgerPath = ledgerFiles['売掛金-DMC.csv']
        if (dmcRecLedgerPath) {
          const lRec = readGeneralLedgerFixture(dmcRecLedgerPath)
          const sumRec = (side: 'debit' | 'credit') =>
            omitted.journal.entries.reduce(
              (acc, entry) => acc + entry[side].filter(l => l.account === 'receivable').reduce((s, l) => s + l.amount, 0n),
              0n,
            )
          expect(sumRec('debit')).toBe(lRec.totalDebit)
          expect(sumRec('credit')).toBe(lRec.totalCredit)
          expect(omitted.journal.closingBalances.receivable).toBe(lRec.closingBalance)
        }

        const withTransit = buildDmcJournal(statements, { year, useIntermediateAccount: true })
        for (const formatId of ['yayoi', 'freee', 'moneyforward', 'freeway'] as const) {
          const format = getExportFormat(formatId)
          const ctx = createExportContext({
            year,
            monthTag: 'all',
            accounts: withTransit.journal.accounts,
            excludeBank: true,
            taxMode: 'taxable',
            simplifiedClass: '5',
            bankAccountName: '普通預金',
            useSubAccounts: false,
            accountAliases: formatId === 'yayoi' ? { bankTransit: '未収金', sales: '売上高' } : formatId === 'freeway' ? {} : { sales: '売上高' },
            subAccounts: {},
            freewayCompanyCode: '0',
            freewayAccountCodes: defaultFreewayAccountCodes,
          })
          const result = runExport(format, withTransit.journal.entries, ctx)
          expect(result.issues, `${formatId} export issues`).toEqual([])
          expect(result.warnings, `${formatId} export warnings`).toEqual([])
          expect(result.rows.length).toBeGreaterThan(0)
          expect(result.excludedEntryCount).toBe(0)
        }
      })
    }
  }
})

describe.skipIf(!manifest || !sampleDir)('Uber PDF vs Uber CSV oracle verification', () => {
  const csvYears = Object.keys(manifest?.uberCsv ?? {}).sort()

  for (const yearStr of csvYears) {
    const year = Number(yearStr)
    const csvRel = manifest?.uberCsv?.[yearStr]
    const pdfRel = manifest?.uberPdf?.[yearStr] ?? `uber-pdf/${yearStr}`
    const pdfDir = sampleDir ? resolve(sampleDir, pdfRel) : ''
    if (!csvRel || !pdfDir || !existsSync(pdfDir)) continue

    it(`Uber ${year}: PDF model matches CSV oracle for sales, cash, bank deposits, arrears returns, and closing balances`, () => {
      const statements = loadUberPdfStatementsFromDir(pdfDir, year)
      expect(statements.length).toBeGreaterThan(0)

      const csvTransactions = parseUberPaymentCsv(readFixtureCsv(csvRel))
      expect(csvTransactions.length).toBeGreaterThan(0)

      const pdfResult = buildUberPdfJournal(statements, {
        year,
        yearBoundaryMode: 'split',
        useIntermediateAccount: true,
      })

      const ledgerFiles = manifest?.ledger?.[yearStr] ?? {}
      const suffix = year === 2023 ? '' : '-Uber'
      const salesRel = ledgerFiles[`売上高${suffix}.csv`]
      const recRel = ledgerFiles[`売掛金${suffix}.csv`]

      const yearEndCarryoverPayout = year === 2024 || year === 2025
        ? parseUberPaymentCsv(readFixtureCsv(manifest!.uberCsv!['2024'])).find(
            tx => tx.date === '2024-12-30' && tx.bankDeposit > 0,
          )
        : undefined
      const independentOpeningRec = recRel
        ? (year === 2025 && yearEndCarryoverPayout
            ? readGeneralLedgerFixture(recRel).openingBalance - BigInt(yearEndCarryoverPayout.bankDeposit)
            : readGeneralLedgerFixture(recRel).openingBalance)
        : pdfResult.journal.openingBalances.receivable

      // 0. PDFモデルの自動算出期首残高が実元帳の前期繰越と一致すること
      expect(pdfResult.journal.openingBalances.receivable).toBe(independentOpeningRec)

      const csvResult = buildUberCsvBookkeeping(csvTransactions, {
        year,
        openingBalances: { receivable: independentOpeningRec },
        useIntermediateAccount: true,
      })

      expect(pdfResult.journal.issues).toEqual([])
      expect(csvResult.journal.issues).toEqual([])

      // 1. 年間売上・全12ヶ月別売上・現金受取の1円単位一致
      expect(pdfResult.journal.closingBalances.sales).toBe(BigInt(csvResult.totals.sales))
      expect(pdfResult.journal.closingBalances.cash).toBe(BigInt(csvResult.totals.cashReceived))
      const lSales = salesRel ? readGeneralLedgerFixture(salesRel) : null
      for (let month = 1; month <= 12; month++) {
        const pdfMonthSales = pdfResult.journal
          .entriesForMonths([month])
          .reduce((acc, e) => acc + e.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n), 0n)
        const csvMonthSales = csvResult.journal
          .entriesForMonths([month])
          .reduce((acc, e) => acc + e.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n), 0n)
        expect(pdfMonthSales, `Uber ${year}-${month} PDF vs CSV sales`).toBe(csvMonthSales)
        if (lSales) {
          expect(pdfMonthSales, `Uber ${year}-${month} PDF vs ledger sales`).toBe(lSales.byMonth.get(month)?.credit ?? 0n)
        }
      }

      // 2. 年間銀行入金・返還送金の1円単位一致
      const pdfDeposits = pdfResult.bankEvents.filter(e => e.kind === '入金')
      const pdfReturns = pdfResult.bankEvents.filter(e => e.kind === '返還送金')
      const csvDeposits = csvResult.bankEvents.filter(e => e.kind === '入金')
      const csvReturns = csvResult.bankEvents.filter(e => e.kind === '返還送金')

      const sumEvents = (list: readonly { amount: number }[]) => list.reduce((acc, e) => acc + e.amount, 0)
      expect(sumEvents(pdfDeposits)).toBe(csvResult.totals.bankDeposit)
      expect(sumEvents(pdfReturns)).toBe(csvResult.totals.bankReturn)

      // 3. 入金・返還送金の個別イベント（日付・金額）が一致すること（同日内の順序は金額順で正規化）
      const sortEvents = (list: readonly { settlementDate: string; amount: number }[]) =>
        list
          .map(e => [e.settlementDate, e.amount] as [string, number])
          .sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1])
      expect(sortEvents(pdfReturns)).toEqual(sortEvents(csvReturns))
      expect(sortEvents(pdfDeposits)).toEqual(sortEvents(csvDeposits))

      // 4. 複式簿記の全残高一致
      expect(pdfResult.journal.closingBalances.bankTransit).toBe(csvResult.journal.closingBalances.bankTransit)
      expect(pdfResult.journal.closingBalances.bankReturnTransit).toBe(csvResult.journal.closingBalances.bankReturnTransit)
      expect(pdfResult.journal.closingBalances.receivable).toBe(csvResult.journal.closingBalances.receivable)
      expect(pdfResult.journal.closingBalances.depositsHeld).toBe(csvResult.journal.closingBalances.depositsHeld)
      expect(pdfResult.journal.closingBalances.advance).toBe(csvResult.journal.closingBalances.advance)
      expect(pdfResult.journal.closingBalances.settlementReceipts).toBe(csvResult.journal.closingBalances.settlementReceipts)

      // 5. 省略圧縮 + 直接消込モードでも期末残高が一致すること
      const pdfDirect = buildUberPdfJournal(statements, {
        year,
        yearBoundaryMode: 'split',
        omitCashOffsetAsCashSale: true,
        useIntermediateAccount: false,
      })
      const csvDirect = buildUberCsvBookkeeping(csvTransactions, {
        year,
        openingBalances: { receivable: independentOpeningRec },
        omitCashOffsetAsCashSale: true,
        useIntermediateAccount: false,
      })
      expect(pdfDirect.journal.closingBalances).toEqual(csvDirect.journal.closingBalances)

      // 6. サービス層 (buildUberServiceData) のキー非重複・相手科目内訳金額一致
      for (const useIntermediateAccount of [true, false]) {
        const svcData = buildUberServiceData(
          {
            year,
            commonSettings: initialCommonLedgerSettings(),
            serviceSettings: initialServiceYearSettings(),
            openingBalances: {},
            useIntermediateAccount,
          },
          statements,
          0,
        )
        const keys = svcData.bankEvents.map(e => e.key)
        expect(new Set(keys).size).toBe(keys.length)
        for (const ev of svcData.bankEvents) {
          const breakdownSum = ev.breakdown.reduce((acc, item) => acc + item.amount, 0n)
          expect(breakdownSum, `breakdown sum for ${ev.key}`).toBe(BigInt(ev.amount))
        }
      }

      // 7. 実銀行明細 (bank/fixture) との UBER 入出金合計一致
      const bankFixtureRel = `bank/fixture/${year}.csv`
      if (existsSync(resolve(sampleDir!, bankFixtureRel))) {
        const bankRows = Papa.parse<Record<string, string>>(readFixtureCsv(bankFixtureRel), {
          header: true,
          skipEmptyLines: true,
        }).data
        let bankInSum = 0
        let bankOutSum = 0
        for (const row of bankRows) {
          const desc = `${row['摘要'] ?? ''} ${row['摘要内容'] ?? ''}`.toUpperCase()
          if (desc.includes('UBER') || desc.includes('ＵＢＥＲ') || desc.includes('ｳｰﾊﾞ')) {
            bankInSum += parseYen(row['預かり金額'])
            bankOutSum += parseYen(row['支払い金額'])
          }
        }
        const carryoverAmt = yearEndCarryoverPayout?.bankDeposit ?? 0
        const expectedPdfDepositTotal = year === 2024
          ? bankInSum + carryoverAmt
          : year === 2025
            ? bankInSum - carryoverAmt
            : bankInSum
        expect(sumEvents(pdfDeposits)).toBe(expectedPdfDepositTotal)
        if (bankOutSum > 0) {
          expect(sumEvents(pdfReturns)).toBe(bankOutSum)
        }
      }

      // 8. 4大会計ソフト CSV 書き出し結合テスト
      for (const formatId of ['yayoi', 'freee', 'moneyforward', 'freeway'] as const) {
        const format = getExportFormat(formatId)
        const ctx = createExportContext({
          year,
          monthTag: 'all',
          accounts: pdfResult.journal.accounts,
          excludeBank: true,
          taxMode: 'taxable',
          simplifiedClass: '5',
          bankAccountName: '普通預金',
          useSubAccounts: false,
          accountAliases: formatId === 'yayoi' ? { bankTransit: '未収金', sales: '売上高' } : formatId === 'freeway' ? {} : { sales: '売上高' },
          subAccounts: {},
          freewayCompanyCode: '0',
          freewayAccountCodes: defaultFreewayAccountCodes,
        })
        const exportRes = runExport(format, pdfResult.journal.entries, ctx)
        expect(exportRes.issues, `${year} ${formatId} export issues`).toEqual([])
        expect(exportRes.warnings, `${year} ${formatId} export warnings`).toEqual([])
        expect(exportRes.rows.length).toBeGreaterThan(0)
        expect(exportRes.excludedEntryCount).toBe(0)
      }
    })
  }
})

describe.skipIf(!manifest || !sampleDir)('Uber CSV oracle vs uber-ledger fixture verification', () => {
  const csvYears = Object.keys(manifest?.uberCsv ?? {}).sort()

  for (const yearStr of csvYears) {
    const year = Number(yearStr)
    const csvRel = manifest?.uberCsv?.[yearStr]
    const ledgerFiles = manifest?.ledger?.[yearStr] ?? {}
    const suffix = year === 2023 ? '' : '-Uber'
    const salesRel = ledgerFiles[`売上高${suffix}.csv`]
    const cashRel = ledgerFiles[`現金${suffix}.csv`]
    const recRel = ledgerFiles[`売掛金${suffix}.csv`]
    const advRel = ledgerFiles[`仮払金${suffix}.csv`]
    const depRel = ledgerFiles[`預り金${suffix}.csv`]
    if (!csvRel || !salesRel || !cashRel || !recRel || !advRel || !depRel) continue

    it(`Uber ${year}: CSV oracle matches uber-ledger fixtures (monthly sales & 5 ledger accounts)`, () => {
      const csvTransactions = parseUberPaymentCsv(readFixtureCsv(csvRel))
      const lSales = readGeneralLedgerFixture(salesRel)
      const lCash = readGeneralLedgerFixture(cashRel)
      const lRec = readGeneralLedgerFixture(recRel)
      const lAdv = readGeneralLedgerFixture(advRel)
      const lDep = readGeneralLedgerFixture(depRel)

      // 2024年末 12/30 の銀行振込 (35,246円) は銀行休業により 2025-01-06 着金のため、
      // 元帳との比較時は年跨ぎ振込日のズレを補正して突合する
      const yearEndCarryoverPayout = year === 2024 || year === 2025
        ? parseUberPaymentCsv(readFixtureCsv(manifest!.uberCsv!['2024'])).find(
            tx => tx.date === '2024-12-30' && tx.bankDeposit > 0,
          )
        : undefined
      const bankDateOverrides = year === 2024 && yearEndCarryoverPayout
        ? { [`uber-csv:${yearEndCarryoverPayout.id}`]: '2025-01-06' }
        : undefined

      const openingRec = year === 2025 && yearEndCarryoverPayout
        ? lRec.openingBalance - BigInt(yearEndCarryoverPayout.bankDeposit)
        : lRec.openingBalance

      const csvResult = buildUberCsvBookkeeping(csvTransactions, {
        year,
        openingBalances: { receivable: openingRec },
        omitCashOffsetAsCashSale: true,
        useIntermediateAccount: false,
        bankDateOverrides,
      })
      expect(csvResult.journal.issues).toEqual([])

      const sumSide = (account: 'receivable' | 'advance' | 'depositsHeld', side: 'debit' | 'credit') =>
        csvResult.journal.entries.reduce(
          (acc, entry) => acc + entry[side].filter(l => l.account === account).reduce((s, l) => s + l.amount, 0n),
          0n,
        )

      // 1. 年間売上高・全月別売上高の一致
      expect(csvResult.journal.closingBalances.sales).toBe(lSales.totalCredit)
      for (const [month, monthTotals] of lSales.byMonth) {
        const actualMonthSales = csvResult.journal
          .entriesForMonths([month])
          .reduce(
            (acc, entry) => acc + entry.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n),
            0n,
          )
        expect(actualMonthSales, `Uber ${year}-${month} sales`).toBe(monthTotals.credit)
      }

      // 2. 現金・仮払金・預り金の一致
      expect(csvResult.journal.closingBalances.cash).toBe(lCash.totalDebit)
      expect(sumSide('advance', 'debit')).toBe(lAdv.totalDebit)
      expect(sumSide('advance', 'credit')).toBe(lAdv.totalCredit)
      expect(csvResult.journal.closingBalances.advance).toBe(lAdv.closingBalance)
      expect(sumSide('depositsHeld', 'debit')).toBe(lDep.totalDebit)
      expect(sumSide('depositsHeld', 'credit')).toBe(lDep.totalCredit)
      expect(csvResult.journal.closingBalances.depositsHeld).toBe(lDep.closingBalance)

      // 3. 売掛金（発生・回収・期末残高）の一致
      expect(sumSide('receivable', 'debit')).toBe(lRec.totalDebit)
      const carryoverCredit = year === 2025 && yearEndCarryoverPayout ? BigInt(yearEndCarryoverPayout.bankDeposit) : 0n
      expect(sumSide('receivable', 'credit') + carryoverCredit).toBe(lRec.totalCredit)
      expect(csvResult.journal.closingBalances.receivable).toBe(lRec.closingBalance)
    })
  }
})

describe.skipIf(!manifest || !sampleDir)('RocketNow real ledger & bank fixture verification', () => {
  const ledgerYears = Object.keys(manifest?.ledger ?? {}).sort()

  for (const yearStr of ledgerYears) {
    const year = Number(yearStr)
    const ledgerFiles = manifest!.ledger[yearStr] ?? {}
    const salesRel = ledgerFiles['売上高-Rocket.csv']
    const recRel = ledgerFiles['売掛金-Rocket.csv']
    if (!salesRel || !recRel) continue

    it(`RocketNow ${year}: parseRocketNowText + bookkeeper + service layer match ledger, bank fixture, and 4 exports`, () => {
      const lSales = readGeneralLedgerFixture(salesRel)
      const lRec = readGeneralLedgerFixture(recRel)

      const salesRows = Papa.parse<Record<string, string>>(readFixtureCsv(salesRel), {
        header: true,
        skipEmptyLines: true,
      }).data

      const tsvLines: string[] = []
      for (const row of salesRows) {
        const summary = (row['摘要'] ?? '').trim()
        const m = summary.match(/(\d{4}\/\d{2}\/\d{2})-(\d{4}\/\d{2}\/\d{2})/)
        if (!m) continue
        const amount = parseYen(row['貸方'])
        if (amount > 0) {
          tsvLines.push(`${m[1]}〜${m[2]}\t${amount}`)
        }
      }

      const parsed = parseRocketNowText(tsvLines.join('\n'))
      expect(parsed.errors).toEqual([])
      expect(parsed.rows.length).toBeGreaterThan(0)
      const statements = parsed.rows.map(r => ({
        ...r,
        id: buildRocketNowPeriodKey(r.startDate, r.endDate),
      }))

      // 1. 中間仕訳 OFF での元帳一致（年間売上・月別売上・売掛金借方/貸方/期末残高）
      const direct = buildRocketNowJournal(statements, {
        year,
        useIntermediateAccount: false,
      })
      expect(direct.journal.issues).toEqual([])
      expect(direct.journal.closingBalances.sales).toBe(lSales.totalCredit)
      for (const [month, monthTotals] of lSales.byMonth) {
        const actualMonthSales = direct.journal
          .entriesForMonths([month])
          .reduce(
            (acc, entry) => acc + entry.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n),
            0n,
          )
        expect(actualMonthSales, `RocketNow ${year}-${month} sales`).toBe(monthTotals.credit)
      }

      const sumRec = (side: 'debit' | 'credit') =>
        direct.journal.entries.reduce(
          (acc, entry) => acc + entry[side].filter(l => l.account === 'receivable').reduce((s, l) => s + l.amount, 0n),
          0n,
        )
      expect(sumRec('debit')).toBe(lRec.totalDebit)
      expect(sumRec('credit')).toBe(lRec.totalCredit)
      expect(direct.journal.closingBalances.receivable).toBe(lRec.closingBalance)

      // 2. 実銀行明細 (bank/fixture) のシ－ピ－ワンジヤパン入金イベントと日付・金額が完全一致すること
      const bankFixtureRel = `bank/fixture/${year}.csv`
      if (existsSync(resolve(sampleDir!, bankFixtureRel))) {
        const bankRows = Papa.parse<Record<string, string>>(readFixtureCsv(bankFixtureRel), {
          header: true,
          skipEmptyLines: true,
        }).data
        const expectedBankDeposits = bankRows
          .filter(r => `${r['摘要'] ?? ''} ${r['摘要内容'] ?? ''}`.includes('シ－ピ－ワンジヤパン'))
          .map(r => {
            const [y, m, d] = (r['日付'] ?? '').trim().split('/').map(Number)
            const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            return [iso, parseYen(r['預かり金額'])] as [string, number]
          })
          .sort((a, b) => a[0].localeCompare(b[0]))

        expect(direct.bankEvents.map(e => [e.settlementDate, e.amount])).toEqual(expectedBankDeposits)
      }

      // 3. サービス層 (buildRocketNowServiceData) のキー非重複・内訳一致
      for (const useIntermediateAccount of [true, false]) {
        const svcData = buildRocketNowServiceData(
          {
            year,
            commonSettings: initialCommonLedgerSettings(),
            serviceSettings: initialServiceYearSettings(),
            openingBalances: {},
            useIntermediateAccount,
          },
          statements,
          0,
        )
        const keys = svcData.bankEvents.map(e => e.key)
        expect(new Set(keys).size).toBe(keys.length)
        for (const ev of svcData.bankEvents) {
          const sum = ev.breakdown.reduce((acc, b) => acc + b.amount, 0n)
          expect(sum).toBe(BigInt(ev.amount))
        }
      }

      // 4. 中間仕訳 ON での4大会計ソフト CSV 書き出し結合テスト
      const withTransit = buildRocketNowJournal(statements, {
        year,
        useIntermediateAccount: true,
      })
      for (const formatId of ['yayoi', 'freee', 'moneyforward', 'freeway'] as const) {
        const format = getExportFormat(formatId)
        const ctx = createExportContext({
          year,
          monthTag: 'all',
          accounts: withTransit.journal.accounts,
          excludeBank: true,
          taxMode: 'taxable',
          simplifiedClass: '5',
          bankAccountName: '普通預金',
          useSubAccounts: false,
          accountAliases: formatId === 'yayoi' ? { bankTransit: '未収金', sales: '売上高' } : formatId === 'freeway' ? {} : { sales: '売上高' },
          subAccounts: {},
          freewayCompanyCode: '0',
          freewayAccountCodes: defaultFreewayAccountCodes,
        })
        const exportRes = runExport(format, withTransit.journal.entries, ctx)
        expect(exportRes.issues, `RocketNow ${year} ${formatId} export issues`).toEqual([])
        expect(exportRes.warnings, `RocketNow ${year} ${formatId} export warnings`).toEqual([])
        expect(exportRes.rows.length).toBeGreaterThan(0)
        expect(exportRes.excludedEntryCount).toBe(0)
      }
    })
  }
})
