import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useYearsStore } from '../src/app/stores/years.ts'
import { registerWebMcpTools } from '../src/app/webmcp/register.ts'
import { createWebMcpTools } from '../src/app/webmcp/tools.ts'
import type { ModelContextToolDefinition } from '../src/app/webmcp/types.ts'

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
      { path: '/years', name: 'years', component: dummy },
      { path: '/:year/import', name: 'import', component: dummy },
      { path: '/:year/settings', name: 'settings', component: dummy },
      { path: '/:year/review', name: 'review', component: dummy },
      { path: '/:year/export', name: 'export', component: dummy },
      { path: '/:year/ledger', name: 'ledger', component: dummy },
    ],
  })
}

function parseResult(res: { content: Array<{ text: string }> }) {
  return JSON.parse(res.content[0].text)
}

describe('WebMCP adapter & tools', () => {
  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    delete (globalThis as { document?: unknown }).document
  })

  it('registers all tools on document.modelContext and no-ops when unsupported', async () => {
    const store = useYearsStore()
    const router = makeTestRouter()
    expect(await registerWebMcpTools({ store, router })).toBe(0)

    const registered: ModelContextToolDefinition[] = []
    ;(globalThis as { document?: unknown }).document = {
      modelContext: {
        registerTool(tool: ModelContextToolDefinition) {
          registered.push(tool)
        },
      },
    }

    const count = await registerWebMcpTools({ store, router })
    expect(count).toBe(registered.length)
    expect(registered.map(t => t.name)).toEqual(
      expect.arrayContaining([
        'get_app_context',
        'get_year_summary',
        'get_trial_balance',
        'get_ledger_issues',
        'search_journal_entries',
        'import_rocketnow_statements',
        'navigate_to',
      ]),
    )
  })

  it('imports RocketNow statements (auto-enabling service, normalizing YYYYMMDD, merging duplicates) and queries summary/trial balance/journal', async () => {
    const store = useYearsStore()
    const router = makeTestRouter()
    await store.createYear(2025, null, ['uber'])

    const tools = new Map(createWebMcpTools({ store, router }).map(t => [t.name, t]))

    // 1. 原本形式そのまま (YYYYMMDD / 最小入力 startDate + amount) で取り込み
    const importRes = await tools.get('import_rocketnow_statements')!.execute({
      statements: [
        { startDate: '20251112', amount: 12000 },
        { startDate: '20251119', endDate: '20251125', payoutDate: '20251128', deliveryCount: 2, amount: 3000 },
        { startDate: '2025-11-26', amount: 5000 },
        { startDate: '2025-12-03', amount: 10000 },
        { startDate: '2025-12-10', amount: 8000 },
        { startDate: '2025-12-17', amount: 6000 },
      ],
    })
    expect(importRes.isError).toBeUndefined()
    const importData = parseResult(importRes)
    expect(importData.autoEnabledService).toBe(true)
    expect(importData.added).toBe(6)
    expect(importData.totalAmount).toBe(44000)
    expect(router.currentRoute.value.fullPath).toBe('/2025/import?service=rocketnow')

    // 2. 同じ期間を再取り込みすると上書きマージされる
    const mergeRes = await tools.get('import_rocketnow_statements')!.execute({
      statements: [{ startDate: '2025-11-12', amount: 12000 }],
    })
    expect(parseResult(mergeRes)).toMatchObject({ added: 0, updated: 1, totalCount: 6 })

    // 3. 不正入力はエラーを返し、既存データを壊さない
    const badRes = await tools.get('import_rocketnow_statements')!.execute({
      statements: [{ startDate: '2024-11-12', amount: -100 }],
    })
    expect(badRes.isError).toBe(true)
    expect(store.yearData.services.rocketnow?.rocketNowStatements).toHaveLength(6)

    // 4. Read 系ツールで集計・試算表・仕訳検索ができる
    const summary = parseResult(await tools.get('get_year_summary')!.execute({}))
    const rnSummary = summary.services.find((s: { serviceId: string }) => s.serviceId === 'rocketnow')
    expect(rnSummary.sales).toBe(44000)

    const tb = parseResult(await tools.get('get_trial_balance')!.execute({ serviceId: 'rocketnow' }))
    expect(tb.totals.sales).toBe(44000)
    expect(tb.closing.receivable).toBe(0)

    const journal = parseResult(await tools.get('search_journal_entries')!.execute({ serviceId: 'rocketnow', month: 11 }))
    expect(journal.totalMatched).toBeGreaterThan(0)
  })
})
