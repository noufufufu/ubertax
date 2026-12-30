import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  normalizeCustomJournalEntry,
  parseCustomJournalText,
  validateCustomJournalEntry,
  type CustomJournalEntry,
} from '../src/domain/customJournal/index.ts'
import { ChartOfAccounts, JournalEntry } from '../src/domain/ledger/index.ts'
import {
  createExportContext,
  freeeFormat,
  freewayFormat,
  moneyForwardFormat,
  runExport,
  yayoiFormat,
} from '../src/export/index.ts'
import { useYearsStore } from '../src/app/stores/years.ts'
import { createWebMcpTools } from '../src/app/webmcp/tools.ts'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear() { map.clear() },
    getItem(key: string) { return map.get(key) ?? null },
    key(index: number) { return [...map.keys()][index] ?? null },
    removeItem(key: string) { map.delete(key) },
    setItem(key: string, value: string) { map.set(key, value) },
  }
}

function makeTestRouter() {
  const dummy = { template: '<div />' }
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: dummy },
      { path: '/:year/custom-journal', name: 'custom-journal', component: dummy },
    ],
  })
}

function parseResult(res: { content: Array<{ text: string }> }) {
  return JSON.parse(res.content[0].text)
}

describe('customJournal domain', () => {
  it('normalizes valid entries and rejects invalid ones', () => {
    const valid = normalizeCustomJournalEntry({
      date: '2025-03-10',
      debitAccount: ' 車両費 ',
      creditAccount: ' 事業主借 ',
      amount: 3500,
      description: 'ENEOS 給油',
      debitTax: 'taxable_purchase_10',
    })
    expect(valid).not.toBeNull()
    expect(valid?.debitAccount).toBe('車両費')
    expect(valid?.creditAccount).toBe('事業主借')
    expect(valid?.debitTax).toBe('taxable_purchase_10')
    expect(valid?.creditTax).toBe('auto')

    expect(normalizeCustomJournalEntry({ date: 'invalid', debitAccount: '車両費', creditAccount: '現金', amount: 100 })).toBeNull()
    expect(normalizeCustomJournalEntry({ date: '2025-03-10', debitAccount: '車両費', creditAccount: '現金', amount: 0 })).toBeNull()
  })

  it('validates fiscal year errors and bank account warnings', () => {
    const entry: CustomJournalEntry = {
      id: 'cj-1',
      sheetId: 'default',
      date: '2024-12-31',
      debitAccount: '車両費',
      debitSubAccount: '',
      creditAccount: '普通預金',
      creditSubAccount: '',
      amount: 4200,
      description: '給油',
      debitTax: 'auto',
      creditTax: 'auto',
    }
    const issues = validateCustomJournalEntry(entry, 2025)
    expect(issues.some(i => i.level === 'error')).toBe(true)
    expect(issues.some(i => i.level === 'warning')).toBe(true)
  })

  it('parses fenced CSV, reordered form headers, TSV, and headerless rows', () => {
    const fencedCsv = [
      '```csv',
      '金額（円）,日付,摘要,貸方勘定科目,借方勘定科目',
      '3500,2025/4/5,"ENEOS, 給油",事業主借,車両費',
      '¥2800,20250412,出光 給油,事業主借,車両費',
      '```',
    ].join('\n')
    const res1 = parseCustomJournalText(fencedCsv, 'sheet-gas')
    expect(res1.errors).toEqual([])
    expect(res1.entries).toHaveLength(2)
    expect(res1.entries[0]).toMatchObject({
      sheetId: 'sheet-gas',
      date: '2025-04-05',
      debitAccount: '車両費',
      creditAccount: '事業主借',
      amount: 3500,
      description: 'ENEOS, 給油',
    })
    expect(res1.entries[1].date).toBe('2025-04-12')
    expect(res1.entries[1].amount).toBe(2800)

    const tsv = '2025-05-01\t売掛金\t売上高\t12000\tスポット案件'
    const res2 = parseCustomJournalText(tsv, 'sheet-sales')
    expect(res2.errors).toEqual([])
    expect(res2.entries[0]).toMatchObject({
      sheetId: 'sheet-sales',
      date: '2025-05-01',
      debitAccount: '売掛金',
      creditAccount: '売上高',
      amount: 12000,
      description: 'スポット案件',
    })

    const bad = parseCustomJournalText('日付,借方勘定科目,貸方勘定科目,金額\ninvalid,車両費,事業主借,0')
    expect(bad.entries).toEqual([])
    expect(bad.errors.length).toBeGreaterThan(0)
  })
})

describe('customJournal export merge', () => {
  const chart = new ChartOfAccounts()
  const ledgerEntries: JournalEntry[] = [
    new JournalEntry(
      1,
      { id: 'u-1', serviceId: 'uber', date: '2025-02-01', businessDate: '2025-02-01' },
      'Uber 売上',
      [{ account: 'receivable', amount: 10000n }],
      [{ account: 'sales', amount: 10000n }],
      {},
    ),
    new JournalEntry(
      2,
      { id: 'u-2', serviceId: 'uber', date: '2025-02-20', businessDate: '2025-02-20' },
      'Uber 売上',
      [{ account: 'receivable', amount: 5000n }],
      [{ account: 'sales', amount: 5000n }],
      {},
    ),
  ]

  const customEntries: CustomJournalEntry[] = [
    {
      id: 'cj-gas',
      sheetId: 'default',
      date: '2025-02-10',
      debitAccount: '車両費',
      debitSubAccount: 'ガソリン',
      creditAccount: '事業主借',
      creditSubAccount: '',
      amount: 3300,
      description: 'ENEOS 給油',
      debitTax: 'taxable_purchase_10',
      creditTax: 'exempt',
    },
  ]

  it('merges custom entries in date order for freee, yayoi, and moneyforward with tax overrides', () => {
    const ctx = createExportContext({
      year: 2025,
      accounts: chart.accounts,
      excludeBank: true,
      taxMode: 'taxable',
      extraAllowedAccounts: ['車両費', '事業主借'],
    })

    const freeeRes = runExport(freeeFormat, ledgerEntries, ctx, customEntries)
    expect(freeeRes.issues).toEqual([])
    expect(freeeRes.entryCount).toBe(3)
    expect(freeeRes.rows.map(r => r.date)).toEqual(['2025/02/01', '2025/02/10', '2025/02/20'])
    expect(freeeRes.rows[1].debitAccount).toBe('車両費')
    expect(freeeRes.rows[1].debitSubAccount).toBe('ガソリン')
    expect(freeeRes.rows[1].debitTax).toBe('課対仕入10%')
    expect(freeeRes.rows[1].debitTaxAmount).toBe('300')
    expect(freeeRes.rows[1].creditTax).toBe('対象外')
    expect(freeeRes.rows[1].creditTaxAmount).toBe('0')

    const yayoiRes = runExport(yayoiFormat, ledgerEntries, ctx, customEntries)
    expect(yayoiRes.issues).toEqual([])
    expect(yayoiRes.rows[1].debitTax).toBe('課対仕入込10%')
    expect(yayoiRes.rows[1].creditTax).toBe('対象外')

    const mfRes = runExport(moneyForwardFormat, ledgerEntries, ctx, customEntries)
    expect(mfRes.issues).toEqual([])
    expect(mfRes.rows[1].debitTax).toBe('課仕 10%')
    expect(mfRes.rows[1].creditTax).toBe('対象外')
  })

  it('resolves custom account codes in freeway format when configured', () => {
    const ctx = createExportContext({
      year: 2025,
      accounts: chart.accounts,
      excludeBank: true,
      extraAllowedAccounts: ['車両費', '事業主借'],
      freewayAccountCodes: {
        車両費: '8530',
        事業主借: '4910',
      },
    })
    const res = runExport(freewayFormat, ledgerEntries, ctx, customEntries)
    expect(res.issues).toEqual([])
    expect(res.rows[1].debitCode).toBe('8530')
    expect(res.rows[1].creditCode).toBe('4910')
  })
})

describe('WebMCP custom journal tools', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage()
    setActivePinia(createPinia())
  })

  it('imports, lists, and deletes custom journal entries per sheet', async () => {
    const store = useYearsStore()
    const router = makeTestRouter()
    await store.createYear(2025, null, ['uber'])

    const tools = createWebMcpTools({ store, router })
    const importTool = tools.find(t => t.name === 'import_custom_journal_entries')!
    const listTool = tools.find(t => t.name === 'list_custom_journal_entries')!
    const deleteTool = tools.find(t => t.name === 'delete_custom_journal_entries')!

    const importRes = parseResult(
      await importTool.execute({
        year: 2025,
        sheetName: 'ガソリン代',
        entries: [
          {
            id: 'gas-1',
            date: '2025/04/05',
            debitAccount: '車両費',
            creditAccount: '事業主借',
            amount: 2800,
            description: 'ENEOS 給油',
            debitTax: 'taxable_purchase_10',
          },
          {
            id: 'gas-2',
            date: '20250412',
            debitAccount: '車両費',
            creditAccount: '事業主借',
            amount: 3200,
            description: '出光 給油',
          },
        ],
      }),
    )

    expect(importRes.createdSheet).toBe(true)
    expect(importRes.sheetName).toBe('ガソリン代')
    expect(importRes.added).toBe(2)
    expect(importRes.sheetTotalAmount).toBe(6000)
    expect(router.currentRoute.value.name).toBe('custom-journal')
    expect(router.currentRoute.value.query.sheet).toBe(importRes.sheetId)

    // 別シートに追記し、さらに「ガソリン代」シートだけ replaceAll しても別シートが残ることを確認
    await importTool.execute({
      year: 2025,
      sheetName: '他社売上',
      entries: [
        {
          id: 'other-1',
          date: '2025-04-20',
          debitAccount: '売掛金',
          creditAccount: '売上高',
          amount: 12000,
          description: 'スポット案件',
        },
      ],
    })

    const replacedGas = parseResult(
      await importTool.execute({
        year: 2025,
        sheetName: 'ガソリン代',
        replaceAll: true,
        entries: [
          {
            id: 'gas-3',
            date: '2025-04-25',
            debitAccount: '車両費',
            creditAccount: '事業主借',
            amount: 4000,
            description: 'コスモ 給油',
          },
        ],
      }),
    )
    expect(replacedGas.sheetCount).toBe(1)
    expect(replacedGas.sheetTotalAmount).toBe(4000)
    expect(replacedGas.totalCount).toBe(2)

    const listGas = parseResult(await listTool.execute({ year: 2025, sheetName: 'ガソリン代' }))
    expect(listGas.count).toBe(1)
    expect(listGas.totalAmount).toBe(4000)

    const listOther = parseResult(await listTool.execute({ year: 2025, sheetName: '他社売上' }))
    expect(listOther.count).toBe(1)
    expect(listOther.totalAmount).toBe(12000)

    const delSheet = parseResult(await deleteTool.execute({ year: 2025, sheetName: 'ガソリン代', deleteSheet: true }))
    expect(delSheet.deletedCount).toBe(1)
    expect(delSheet.deletedSheet).toBe('ガソリン代')
    expect(delSheet.remainingCount).toBe(1)
  })
})
