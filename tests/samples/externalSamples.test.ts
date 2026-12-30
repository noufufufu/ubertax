import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'
import { buildDmcJournal, parseDmcNumber, parseDmcPeriod } from '../../src/domain/dmc/index.ts'
import type { DmcPaymentStatement } from '../../src/domain/dmc/types.ts'
import { createExportContext, defaultFreewayAccountCodes, getExportFormat, runExport } from '../../src/export/index.ts'
import { resolveSampleDir } from '../../scripts/sample-config.mjs'

interface FixtureManifest {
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
