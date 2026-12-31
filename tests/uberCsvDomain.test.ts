import { describe, expect, it } from 'vitest'
import { buildUberCsvBookkeeping, parseUberPaymentCsv } from './samples/uberCsvDomain.ts'

const CSV_HEADER = [
  '取引ID',
  '備考',
  '決済時間',
  '支払い額:乗車の残高:支払い:受け取った現金',
  '支払い額',
  '支払い額:乗車の残高:支払い:銀行口座に振込済み',
  '支払い額:乗車の残高:受け取り額:未払金の回収',
].join(',')

function csvDoc(rows: string[]): string {
  return '\uFEFF' + [CSV_HEADER, ...rows].join('\n')
}

describe('テスト専用 Uber CSV ドメインモデル (uberCsvDomain)', () => {
  it('BOM 除去・重複取引ID除外・時刻昇順ソート・各金額列の抽出が正しく動く', () => {
    const txs = parseUberPaymentCsv(
      csvDoc([
        'tx-2,eats completed order,2025-01-08 18:00:00 +0900 JST,-1000,500,,',
        'tx-1,eats completed order,2025-01-07 12:00:00 +0900 JST,,800,,',
        'tx-1,eats completed order,2025-01-07 12:00:00 +0900 JST,,800,,',
        'tx-3,so.payout,2025-01-13 04:01:00 +0900 JST,,-1300,-1300,',
        'tx-4,ARREARS_COLLECTION,2025-01-15 12:00:00 +0900 JST,,2000,,2000',
      ]),
    )

    expect(txs.map(t => t.id)).toEqual(['tx-1', 'tx-2', 'tx-3', 'tx-4'])
    expect(txs[0]).toMatchObject({ date: '2025-01-07', sales: 800, cashReceived: 0, bankDeposit: 0, bankReturn: 0 })
    expect(txs[1]).toMatchObject({ date: '2025-01-08', sales: 1500, cashReceived: 1000, bankDeposit: 0, bankReturn: 0 })
    expect(txs[2]).toMatchObject({ date: '2025-01-13', sales: 0, cashReceived: 0, bankDeposit: 1300, bankReturn: 0 })
    expect(txs[3]).toMatchObject({ date: '2025-01-15', sales: 0, cashReceived: 0, bankDeposit: 0, bankReturn: 2000 })
  })

  it('trip fare adjust order の現金・売上取消行を符号付きで相殺し二重計上しない', () => {
    const txs = parseUberPaymentCsv(
      csvDoc([
        'tx-a,eats completed order,2023-01-03 18:45:06.684 +0900 JST,-3438,-1659,,',
        'tx-b,trip fare adjust order,2023-01-03 18:45:54.208 +0900 JST,3438,1659,,',
        'tx-c,trip fare adjust order,2023-01-04 11:40:27.29 +0900 JST,-3438,-1659,,',
      ]),
    )

    expect(txs.map(t => t.cashReceived)).toEqual([3438, -3438, 3438])
    expect(txs.map(t => t.sales)).toEqual([1779, -1779, 1779])

    const res = buildUberCsvBookkeeping(txs, { year: 2023 })
    expect(res.totals).toEqual({
      sales: 1779,
      cashReceived: 3438,
      bankDeposit: 0,
      bankReturn: 0,
    })
    expect(res.journal.closingBalances.sales).toBe(1779n)
    expect(res.journal.closingBalances.cash).toBe(3438n)
    expect(res.journal.closingBalances.depositsHeld).toBe(1659n)
  })

  it('JST 04:00 境界・日曜営業日締め・返還送金と翌週複合回収が正しく記帳される', () => {
    const txs = parseUberPaymentCsv(
      csvDoc([
        // 2025-08-31(日) 20:00 → 2025-08-25..2025-08-31 週（8月計上）
        'w1-1,eats completed order,2025-08-31 20:00:00 +0900 JST,,2000,,',
        // 2025-09-01(月) 03:59 → 04:00前なので同じ 2025-08-25..2025-08-31 週（8月計上）
        'w1-2,eats completed order,2025-09-01 03:59:00 +0900 JST,-5000,-4000,,',
        // 2025-09-01(月) 04:01 → 2025-09-01..2025-09-07 週（9月計上）
        'w2-arr,ARREARS_COLLECTION,2025-09-01 12:00:00 +0900 JST,,2000,,2000',
        'w2-1,eats completed order,2025-09-03 12:00:00 +0900 JST,,3000,,',
        'w2-bank,so.payout,2025-09-08 04:00:00 +0900 JST,,-5000,-5000,',
      ]),
    )

    for (const omitCashOffsetAsCashSale of [false, true]) {
      for (const useIntermediateAccount of [false, true]) {
        const res = buildUberCsvBookkeeping(txs, {
          year: 2025,
          omitCashOffsetAsCashSale,
          useIntermediateAccount,
        })
        expect(res.journal.issues).toEqual([])
        expect(res.journal.closingBalances.sales).toBe(6000n)
        expect(res.journal.closingBalances.cash).toBe(5000n)
        expect(res.journal.closingBalances.receivable).toBe(0n)
        expect(res.journal.closingBalances.depositsHeld).toBe(0n)
        expect(res.journal.closingBalances.advance).toBe(0n)

        const augSales = res.journal
          .entriesForMonths([8])
          .reduce((acc, e) => acc + e.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n), 0n)
        const sepSales = res.journal
          .entriesForMonths([9])
          .reduce((acc, e) => acc + e.credit.filter(l => l.account === 'sales').reduce((s, l) => s + l.amount, 0n), 0n)
        expect(augSales).toBe(3000n)
        expect(sepSales).toBe(3000n)
      }
    }
  })
})
