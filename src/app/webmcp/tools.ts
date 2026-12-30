import type { Router } from 'vue-router'
import {
  createCustomJournalId,
  createCustomSheetId,
  createDefaultCustomSheet,
  normalizeCustomTaxCategory,
  type CustomJournalEntry,
  type CustomJournalSheet,
} from '../../domain/customJournal/index.ts'
import { buildPeriodTrialBalance, type TrialBalanceSnapshot } from '../../domain/ledger/index.ts'
import {
  buildRocketNowPeriodKey,
  estimateRocketNowEndDate,
  estimateRocketNowPayoutDate,
  isValidIsoDate,
  type RocketNowStatement,
} from '../../domain/rocketnow/index.ts'
import {
  getServiceDefinition,
  isServiceId,
  serviceIds,
  type ServiceId,
} from '../services.ts'
import { getEnabledServices } from '../storage/yearsStorage.ts'
import type { useYearsStore } from '../stores/years.ts'
import { jsonToolResult, type ModelContextToolDefinition } from './types.ts'

export interface WebMcpDeps {
  store: ReturnType<typeof useYearsStore>
  router: Router
}

function serializeSnapshot(s: TrialBalanceSnapshot) {
  return {
    receivable: Number(s.receivable),
    depositsHeld: Number(s.depositsHeld),
    advance: Number(s.advance),
    settlementPayments: Number(s.settlementPayments),
    settlementReceipts: Number(s.settlementReceipts),
    bankTransit: Number(s.bankTransit),
    bankReturnTransit: Number(s.bankReturnTransit),
  }
}

async function resolveTargetYear(
  deps: WebMcpDeps,
  rawYear: unknown,
): Promise<{ year: number } | { error: string }> {
  const { store } = deps
  const candidate = typeof rawYear === 'number' && Number.isInteger(rawYear)
    ? rawYear
    : store.years.selected
  if (candidate === null) {
    return { error: '対象年度が選択されていません。先にアプリ上で年度を作成してください。' }
  }
  if (!store.years.list.includes(candidate)) {
    return { error: `${candidate}年度は作成されていません。作成済み年度: ${store.years.list.join(', ') || 'なし'}` }
  }
  if (store.yearData.year !== candidate) {
    await store.selectYear(candidate)
  }
  return { year: candidate }
}

/** `20251112` / `2025/11/12` / `2025-11-12` を `YYYY-MM-DD` へ正規化する */
function normalizeInputDate(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (isValidIsoDate(trimmed)) return trimmed
  const compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (compact) {
    const iso = `${compact[1]}-${compact[2]}-${compact[3]}`
    return isValidIsoDate(iso) ? iso : ''
  }
  const slash = trimmed.match(/^(\d{4})[/.年](\d{1,2})[/.月](\d{1,2})日?$/)
  if (slash) {
    const iso = `${slash[1]}-${slash[2].padStart(2, '0')}-${slash[3].padStart(2, '0')}`
    return isValidIsoDate(iso) ? iso : ''
  }
  return ''
}

export function createWebMcpTools(deps: WebMcpDeps): ModelContextToolDefinition[] {
  const { store, router } = deps

  return [
    {
      name: 'get_app_context',
      description: '現在の画面・選択中の年度・作成済み年度一覧・有効な配達サービスを返します。',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {} },
      execute() {
        const selectedYear = store.years.selected
        const enabledServices = selectedYear !== null ? getEnabledServices(store.years, selectedYear) : []
        return jsonToolResult({
          currentRoute: String(router.currentRoute.value.name ?? ''),
          currentPath: router.currentRoute.value.fullPath,
          selectedYear,
          years: store.years.list,
          enabledServices: enabledServices.map(id => ({
            id,
            label: getServiceDefinition(id).label,
          })),
          availableServices: serviceIds.map(id => ({
            id,
            label: getServiceDefinition(id).label,
          })),
        })
      },
    },

    {
      name: 'get_year_summary',
      description: '指定年度（省略時は選択中年度）のサービス別売上・明細件数・エラー件数・銀行入金イベント件数を返します。',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（西暦4桁、省略時は選択中年度）' },
        },
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const { year } = resolved
        const enabled = getEnabledServices(store.years, year)
        const servicesSummary = enabled.map((sid) => {
          const svc = store.yearData.services[sid]
          const journal = svc?.ledger.journal
          return {
            serviceId: sid,
            label: getServiceDefinition(sid).label,
            sales: Number(journal?.closingBalances.sales ?? 0n),
            closingReceivable: Number(journal?.closingBalances.receivable ?? 0n),
            issueCount: journal?.issues.length ?? 0,
            entryCount: journal?.entries.length ?? 0,
            recordCount: sid === 'demaekan'
              ? (svc?.dmcStatements.length ?? 0)
              : sid === 'rocketnow'
                ? (svc?.rocketNowStatements.length ?? 0)
                : (svc?.uberStatements.length ?? 0),
          }
        })
        return jsonToolResult({
          year,
          bankEventsCount: store.yearData.bankEvents.length,
          services: servicesSummary,
        })
      },
    },

    {
      name: 'get_trial_balance',
      description: '指定年度・サービスの期間別残高試算表（週次または半月次の推移・期末残高）を返します。',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（省略時は選択中年度）' },
          serviceId: { type: 'string', enum: [...serviceIds], description: '対象サービスID' },
        },
        required: ['serviceId'],
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        if (!isServiceId(input.serviceId)) {
          return jsonToolResult({ error: `無効な serviceId です: ${String(input.serviceId)}` }, true)
        }
        const journal = store.yearData.services[input.serviceId]?.ledger.journal
        if (!journal) {
          return jsonToolResult({ error: `${resolved.year}年度の帳簿データが見つかりません。` }, true)
        }
        const granularity = input.serviceId === 'demaekan' ? 'half-month' : 'week'
        const tb = buildPeriodTrialBalance(journal, granularity)
        return jsonToolResult({
          year: resolved.year,
          serviceId: input.serviceId,
          granularity: tb.granularity,
          opening: serializeSnapshot(tb.opening),
          closing: serializeSnapshot(tb.closing),
          totals: {
            sales: Number(tb.totals.sales),
            cashDelta: Number(tb.totals.cashDelta),
            bankIn: Number(tb.totals.bankIn),
            bankOut: Number(tb.totals.bankOut),
            transferFee: Number(tb.totals.transferFee),
            entryCount: tb.totals.entryCount,
            reviewCount: tb.totals.reviewCount,
          },
          rows: tb.rows.map(r => ({
            key: r.key,
            label: r.label,
            startDate: r.startDate,
            endDate: r.endDate,
            sales: Number(r.sales),
            cashDelta: Number(r.cashDelta),
            bankIn: Number(r.bankIn),
            bankOut: Number(r.bankOut),
            transferFee: Number(r.transferFee),
            closing: serializeSnapshot(r.closing),
            hasAlert: r.hasAlert,
          })),
        })
      },
    },

    {
      name: 'get_ledger_issues',
      description: '指定年度の帳簿で検出されているエラー・警告（過入金・残高不整合など）の一覧を返します。',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（省略時は選択中年度）' },
          serviceId: { type: 'string', enum: [...serviceIds], description: 'サービスで絞り込む場合のみ指定' },
        },
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const targets: ServiceId[] = input.serviceId !== undefined
          ? (isServiceId(input.serviceId) ? [input.serviceId] : [])
          : getEnabledServices(store.years, resolved.year)
        if (input.serviceId !== undefined && targets.length === 0) {
          return jsonToolResult({ error: `無効な serviceId です: ${String(input.serviceId)}` }, true)
        }
        const issues = targets.flatMap((sid) => {
          const journal = store.yearData.services[sid]?.ledger.journal
          return (journal?.issues ?? []).map(issue => ({
            serviceId: sid,
            label: getServiceDefinition(sid).label,
            date: issue.date,
            recordId: issue.recordId,
            message: issue.message,
          }))
        })
        return jsonToolResult({ year: resolved.year, count: issues.length, issues })
      },
    },

    {
      name: 'search_journal_entries',
      description: '指定年度の仕訳日記帳をサービス・月・勘定科目名・摘要キーワードで絞り込んで返します（最大50件）。',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（省略時は選択中年度）' },
          serviceId: { type: 'string', enum: [...serviceIds], description: 'サービスで絞り込み' },
          month: { type: 'integer', minimum: 1, maximum: 12, description: '月（1〜12）で絞り込み' },
          account: { type: 'string', description: '勘定科目名の部分一致（例: 売掛金, 未収入金）' },
          keyword: { type: 'string', description: '摘要の部分一致キーワード' },
          limit: { type: 'integer', minimum: 1, maximum: 100, description: '返却上限（既定50）' },
        },
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const targets: ServiceId[] = input.serviceId !== undefined
          ? (isServiceId(input.serviceId) ? [input.serviceId] : [])
          : getEnabledServices(store.years, resolved.year)
        const month = typeof input.month === 'number' ? input.month : null
        const accountFilter = typeof input.account === 'string' ? input.account.trim() : ''
        const keywordFilter = typeof input.keyword === 'string' ? input.keyword.trim() : ''
        const limit = typeof input.limit === 'number' ? Math.min(100, Math.max(1, Math.trunc(input.limit))) : 50

        const matched: Array<Record<string, unknown>> = []
        for (const sid of targets) {
          const journal = store.yearData.services[sid]?.ledger.journal
          if (!journal) continue
          for (const entry of journal.entries) {
            if (month !== null && Number(entry.date.slice(5, 7)) !== month) continue
            if (keywordFilter && !entry.description.includes(keywordFilter)) continue
            const debit = entry.debit.map(l => ({
              account: journal.accounts[l.account]?.name ?? l.account,
              amount: Number(l.amount),
            }))
            const credit = entry.credit.map(l => ({
              account: journal.accounts[l.account]?.name ?? l.account,
              amount: Number(l.amount),
            }))
            if (accountFilter) {
              const hit = [...debit, ...credit].some(l => l.account.includes(accountFilter))
              if (!hit) continue
            }
            matched.push({
              serviceId: sid,
              date: entry.date,
              description: entry.description,
              debit,
              credit,
            })
          }
        }
        matched.sort((a, b) => String(a.date).localeCompare(String(b.date)))
        return jsonToolResult({
          year: resolved.year,
          totalMatched: matched.length,
          entries: matched.slice(0, limit),
        })
      },
    },

    {
      name: 'import_rocketnow_statements',
      description:
        'RocketNow の支払明細書（画像・PDF等）から抽出した週次明細をアプリへ取り込みます。'
        + '各行は startDate（精算期間の開始日 YYYY-MM-DD または YYYYMMDD）と amount（総支払額・10%税込・円）が必須です。'
        + 'endDate（省略時は startDate+6日）、payoutDate（省略時は endDate+3日）、detail（既定「配達」）、deliveryCount は任意です。'
        + '同一の精算期間は上書きマージされ、新規期間は追加されます。取り込み後、RocketNow の取引記録画面を開きます。',
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（省略時は選択中年度）' },
          replaceAll: { type: 'boolean', description: 'true の場合、既存の RocketNow 明細を全置換（既定 false＝期間キーでマージ）' },
          statements: {
            type: 'array',
            description: '取り込む週次明細の配列',
            items: {
              type: 'object',
              properties: {
                startDate: { type: 'string', description: '精算期間の開始日 (例: 2025-11-12 または 20251112)' },
                endDate: { type: 'string', description: '精算期間の終了日 (省略時は開始日+6日)' },
                payoutDate: { type: 'string', description: '支払日 (省略時は終了日+3日)' },
                detail: { type: 'string', description: '詳細 (例: 配達)' },
                deliveryCount: { type: 'integer', description: '配達件数（任意）' },
                amount: { type: 'number', description: '総支払額（円・10%消費税込・1以上の整数）' },
              },
              required: ['startDate', 'amount'],
            },
          },
        },
        required: ['statements'],
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const { year } = resolved

        if (!Array.isArray(input.statements) || input.statements.length === 0) {
          return jsonToolResult({ error: 'statements には1件以上の明細配列を指定してください。' }, true)
        }

        const errors: string[] = []
        const incoming: RocketNowStatement[] = []
        for (let i = 0; i < input.statements.length; i++) {
          const item = input.statements[i]
          if (!item || typeof item !== 'object') {
            errors.push(`${i + 1}件目: オブジェクト形式で指定してください。`)
            continue
          }
          const raw = item as Record<string, unknown>
          const startDate = normalizeInputDate(raw.startDate)
          if (!startDate) {
            errors.push(`${i + 1}件目: startDate の日付形式が不正です（${String(raw.startDate)}）。`)
            continue
          }
          const endDate = raw.endDate ? normalizeInputDate(raw.endDate) : estimateRocketNowEndDate(startDate)
          if (!endDate || startDate > endDate) {
            errors.push(`${i + 1}件目: endDate が不正、または startDate より前です。`)
            continue
          }
          if (Number(endDate.slice(0, 4)) !== year) {
            errors.push(`${i + 1}件目: 締め日（${endDate}）が対象年度（${year}年）と一致しません。`)
            continue
          }
          const payoutDate = raw.payoutDate ? normalizeInputDate(raw.payoutDate) : estimateRocketNowPayoutDate(endDate)
          const amount = typeof raw.amount === 'number'
            ? Math.round(raw.amount)
            : Number(String(raw.amount ?? '').replace(/[,円¥\s]/g, ''))
          if (!Number.isFinite(amount) || amount <= 0) {
            errors.push(`${i + 1}件目: amount は 1 円以上の数値で指定してください。`)
            continue
          }
          const deliveryCount = raw.deliveryCount === undefined || raw.deliveryCount === null || raw.deliveryCount === ''
            ? null
            : Math.max(0, Math.round(Number(raw.deliveryCount)))
          const detail = typeof raw.detail === 'string' && raw.detail.trim() ? raw.detail.trim() : '配達'
          const id = buildRocketNowPeriodKey(startDate, endDate)

          incoming.push({
            id,
            startDate,
            endDate,
            detail,
            payoutDate,
            deliveryCount: deliveryCount !== null && Number.isFinite(deliveryCount) ? deliveryCount : null,
            amount,
          })
        }

        if (errors.length > 0) {
          return jsonToolResult({ error: '入力内容にエラーがあるため取り込みを中止しました。', details: errors }, true)
        }

        // RocketNow がまだ有効化されていない場合は自動で有効化
        const enabled = getEnabledServices(store.years, year)
        let autoEnabledService = false
        if (!enabled.includes('rocketnow')) {
          store.updateEnabledServices(year, [...enabled, 'rocketnow'])
          autoEnabledService = true
        }

        const replaceAll = input.replaceAll === true
        const existing = replaceAll ? [] : (store.yearData.services.rocketnow?.rocketNowStatements ?? [])
        const byId = new Map<string, RocketNowStatement>(existing.map(s => [s.id, s]))
        let added = 0
        let updated = 0
        for (const stmt of incoming) {
          if (byId.has(stmt.id)) updated += 1
          else added += 1
          byId.set(stmt.id, stmt)
        }

        const merged = [...byId.values()]
        const saved = store.saveRocketNowStatements(year, merged)
        const totalAmount = saved.statements.reduce((sum, s) => sum + s.amount, 0)

        await router.push({ name: 'import', params: { year }, query: { service: 'rocketnow' } })

        return jsonToolResult({
          year,
          autoEnabledService,
          added,
          updated,
          totalCount: saved.statements.length,
          totalAmount,
          message: `${year}年度の RocketNow 明細を保存しました（新規 ${added}件・更新 ${updated}件・合計 ${saved.statements.length}件 / ${totalAmount.toLocaleString()}円）。画面上で内容を確認してください。`,
        })
      },
    },

    {
      name: 'list_custom_journal_entries',
      description: '指定年度の追加仕訳シート一覧と仕訳一覧・合計金額を返します。sheetName を指定すると対象シートのみ絞り込みます。',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（西暦4桁、省略時は選択中年度）' },
          sheetName: { type: 'string', description: '絞り込むシート名またはシートID（省略時は全シート）' },
        },
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const { year } = resolved
        const sheets = store.yearData.customJournalSheets?.length
          ? store.yearData.customJournalSheets
          : [createDefaultCustomSheet()]
        const allEntries = store.yearData.customJournalEntries ?? []
        const sheetQuery = typeof input.sheetName === 'string' ? input.sheetName.trim() : ''
        const targetSheet = sheetQuery
          ? sheets.find(s => s.name === sheetQuery || s.id === sheetQuery) ?? null
          : null
        if (sheetQuery && !targetSheet) {
          return jsonToolResult({
            error: `シート「${sheetQuery}」が見つかりません。既存シート: ${sheets.map(s => s.name).join(', ')}`,
          }, true)
        }
        const entries = targetSheet
          ? allEntries.filter(e => e.sheetId === targetSheet.id)
          : allEntries
        const totalAmount = entries.reduce((sum, e) => sum + e.amount, 0)
        return jsonToolResult({
          year,
          sheet: targetSheet,
          sheets: sheets.map((s) => {
            const list = allEntries.filter(e => e.sheetId === s.id)
            return {
              ...s,
              count: list.length,
              totalAmount: list.reduce((sum, e) => sum + e.amount, 0),
            }
          }),
          count: entries.length,
          totalAmount,
          entries,
        })
      },
    },

    {
      name: 'import_custom_journal_entries',
      description:
        'プリペイドカードの利用履歴や未対応サービスの売上など、任意の単一仕訳を指定シート（sheetName）へ一括登録します。replaceAll は指定シート内のみ置換するため他シートを汚しません。',
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（西暦4桁、省略時は選択中年度）' },
          sheetName: {
            type: 'string',
            description: '登録先のシート名（例: "ガソリン代", "Wolt売上"）。存在しない場合は新規作成。省略時は先頭シート。',
          },
          replaceAll: {
            type: 'boolean',
            description: 'true の場合は対象シート内の既存仕訳のみを全置換。省略または false の場合は追記（同一 id は上書き）。',
          },
          entries: {
            type: 'array',
            description: '登録する追加仕訳の配列',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: '任意の一意ID（省略時は自動採番）' },
                date: { type: 'string', description: '取引日（YYYY-MM-DD / YYYY/MM/DD / YYYYMMDD）' },
                debitAccount: { type: 'string', description: '借方勘定科目（例: 車両費, 売掛金）' },
                debitSubAccount: { type: 'string', description: '借方補助科目（任意）' },
                creditAccount: { type: 'string', description: '貸方勘定科目（例: 事業主借, 売上高）' },
                creditSubAccount: { type: 'string', description: '貸方補助科目（任意）' },
                amount: { type: 'integer', description: '金額（1円以上の整数）' },
                description: { type: 'string', description: '摘要（店舗名・内容など）' },
                debitTax: {
                  type: 'string',
                  enum: ['auto', 'exempt', 'taxable_sales_10', 'taxable_purchase_10', 'taxable_purchase_8'],
                  description: '借方税区分（省略時は auto）',
                },
                creditTax: {
                  type: 'string',
                  enum: ['auto', 'exempt', 'taxable_sales_10', 'taxable_purchase_10', 'taxable_purchase_8'],
                  description: '貸方税区分（省略時は auto）',
                },
              },
              required: ['date', 'debitAccount', 'creditAccount', 'amount'],
            },
          },
        },
        required: ['entries'],
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const { year } = resolved

        if (!Array.isArray(input.entries) || input.entries.length === 0) {
          return jsonToolResult({ error: 'entries は 1 件以上の配列で指定してください。' }, true)
        }

        const currentSheets: CustomJournalSheet[] = store.yearData.customJournalSheets?.length
          ? [...store.yearData.customJournalSheets]
          : [createDefaultCustomSheet()]
        const requestedSheetName = typeof input.sheetName === 'string' ? input.sheetName.trim() : ''
        let targetSheet: CustomJournalSheet
        let createdSheet = false

        if (requestedSheetName) {
          const found = currentSheets.find(s => s.name === requestedSheetName || s.id === requestedSheetName)
          if (found) {
            targetSheet = found
          } else {
            targetSheet = {
              id: createCustomSheetId(),
              name: requestedSheetName,
              includeInExport: true,
            }
            currentSheets.push(targetSheet)
            createdSheet = true
          }
        } else {
          targetSheet = currentSheets[0]
        }

        const incoming: CustomJournalEntry[] = []
        const errors: string[] = []
        for (let i = 0; i < input.entries.length; i++) {
          const raw = input.entries[i] as Record<string, unknown> | null
          if (!raw || typeof raw !== 'object') {
            errors.push(`${i + 1}件目: オブジェクトではありません。`)
            continue
          }
          const date = normalizeInputDate(raw.date)
          if (!date) {
            errors.push(`${i + 1}件目: date の日付形式が不正です（${String(raw.date)}）。`)
            continue
          }
          if (Number(date.slice(0, 4)) !== year) {
            errors.push(`${i + 1}件目: 日付（${date}）が対象年度（${year}年）と一致しません。`)
            continue
          }
          const debitAccount = typeof raw.debitAccount === 'string' ? raw.debitAccount.trim() : ''
          const creditAccount = typeof raw.creditAccount === 'string' ? raw.creditAccount.trim() : ''
          if (!debitAccount || !creditAccount) {
            errors.push(`${i + 1}件目: debitAccount と creditAccount は必須です。`)
            continue
          }
          const amount = typeof raw.amount === 'number'
            ? Math.round(raw.amount)
            : Number(String(raw.amount ?? '').replace(/[,円¥\s]/g, ''))
          if (!Number.isFinite(amount) || amount <= 0) {
            errors.push(`${i + 1}件目: amount は 1 円以上の数値で指定してください。`)
            continue
          }
          incoming.push({
            id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : createCustomJournalId(),
            sheetId: targetSheet.id,
            date,
            debitAccount,
            debitSubAccount: typeof raw.debitSubAccount === 'string' ? raw.debitSubAccount.trim() : '',
            creditAccount,
            creditSubAccount: typeof raw.creditSubAccount === 'string' ? raw.creditSubAccount.trim() : '',
            amount,
            description: typeof raw.description === 'string' ? raw.description.trim() : '',
            debitTax: normalizeCustomTaxCategory(raw.debitTax),
            creditTax: normalizeCustomTaxCategory(raw.creditTax),
          })
        }

        if (errors.length > 0) {
          return jsonToolResult({ error: '入力内容にエラーがあるため取り込みを中止しました。', details: errors }, true)
        }

        const replaceAll = input.replaceAll === true
        const allExisting = store.yearData.customJournalEntries ?? []
        const otherSheetEntries = allExisting.filter(e => e.sheetId !== targetSheet.id)
        const sheetExisting = replaceAll ? [] : allExisting.filter(e => e.sheetId === targetSheet.id)
        const byId = new Map<string, CustomJournalEntry>(sheetExisting.map(e => [e.id, e]))
        let added = 0
        let updated = 0
        for (const entry of incoming) {
          if (byId.has(entry.id)) updated += 1
          else added += 1
          byId.set(entry.id, entry)
        }

        const merged = [...otherSheetEntries, ...byId.values()]
        const saved = store.saveCustomJournalEntries(year, merged, currentSheets)
        const sheetEntries = saved.entries.filter(e => e.sheetId === targetSheet.id)
        const sheetTotalAmount = sheetEntries.reduce((sum, e) => sum + e.amount, 0)

        await router.push({
          name: 'custom-journal',
          params: { year },
          query: { sheet: targetSheet.id },
        })

        return jsonToolResult({
          year,
          sheetId: targetSheet.id,
          sheetName: targetSheet.name,
          createdSheet,
          added,
          updated,
          sheetCount: sheetEntries.length,
          sheetTotalAmount,
          totalCount: saved.entries.length,
          message: `${year}年度の追加仕訳シート「${targetSheet.name}」へ保存しました（新規 ${added}件・更新 ${updated}件・このシート計 ${sheetEntries.length}件 / ${sheetTotalAmount.toLocaleString()}円）。画面上で内容を確認してください。`,
        })
      },
    },

    {
      name: 'delete_custom_journal_entries',
      description: '指定年度の追加仕訳を ID 指定で削除、または指定シート内を全削除します。',
      inputSchema: {
        type: 'object',
        properties: {
          year: { type: 'integer', description: '対象年度（西暦4桁、省略時は選択中年度）' },
          sheetName: { type: 'string', description: '対象のシート名またはシートID（deleteAll 時に指定するとそのシートのみ削除）' },
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: '削除する追加仕訳 ID の配列',
          },
          deleteAll: { type: 'boolean', description: 'true の場合は対象シート（未指定時は全シート）の仕訳をすべて削除' },
          deleteSheet: { type: 'boolean', description: 'true の場合は sheetName で指定したシート自体を削除（残り1枚のときは中身のみ空にする）' },
        },
      },
      async execute(input) {
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const { year } = resolved
        const sheets = store.yearData.customJournalSheets?.length
          ? [...store.yearData.customJournalSheets]
          : [createDefaultCustomSheet()]
        const existing = store.yearData.customJournalEntries ?? []
        const sheetQuery = typeof input.sheetName === 'string' ? input.sheetName.trim() : ''
        const targetSheet = sheetQuery
          ? sheets.find(s => s.name === sheetQuery || s.id === sheetQuery) ?? null
          : null

        if (sheetQuery && !targetSheet) {
          return jsonToolResult({ error: `シート「${sheetQuery}」が見つかりません。` }, true)
        }

        if (input.deleteSheet === true) {
          if (!targetSheet) {
            return jsonToolResult({ error: 'deleteSheet には sheetName の指定が必要です。' }, true)
          }
          const nextEntries = existing.filter(e => e.sheetId !== targetSheet.id)
          const nextSheets = sheets.length > 1 ? sheets.filter(s => s.id !== targetSheet.id) : sheets
          const saved = store.saveCustomJournalEntries(year, nextEntries, nextSheets)
          return jsonToolResult({
            year,
            deletedCount: existing.length - saved.entries.length,
            deletedSheet: sheets.length > 1 ? targetSheet.name : null,
            remainingCount: saved.entries.length,
          })
        }

        if (input.deleteAll === true) {
          const nextEntries = targetSheet
            ? existing.filter(e => e.sheetId !== targetSheet.id)
            : []
          const saved = store.saveCustomJournalEntries(year, nextEntries, sheets)
          return jsonToolResult({
            year,
            sheetName: targetSheet?.name ?? null,
            deletedCount: existing.length - saved.entries.length,
            remainingCount: saved.entries.length,
          })
        }

        const idSet = new Set(Array.isArray(input.ids) ? input.ids.map(String) : [])
        if (idSet.size === 0) {
          return jsonToolResult({ error: 'ids、deleteAll: true、または deleteSheet: true を指定してください。' }, true)
        }
        const next = existing.filter(e => !idSet.has(e.id))
        const deletedCount = existing.length - next.length
        store.saveCustomJournalEntries(year, next, sheets)
        return jsonToolResult({ year, deletedCount, remainingCount: next.length })
      },
    },

    {
      name: 'navigate_to',
      description: 'アプリ内の指定画面へ遷移します。',
      inputSchema: {
        type: 'object',
        properties: {
          route: {
            type: 'string',
            enum: [
              'home',
              'years',
              'import',
              'settings',
              'review',
              'export',
              'custom-journal',
              'ledger',
            ],
            description: '遷移先の画面名',
          },
          year: { type: 'integer', description: '対象年度（省略時は選択中年度）' },
          serviceId: { type: 'string', enum: [...serviceIds], description: 'import 画面のときの対象サービス' },
        },
        required: ['route'],
      },
      async execute(input) {
        const routeName = String(input.route ?? '')
        if (routeName === 'home' || routeName === 'years') {
          await router.push({ name: routeName })
          return jsonToolResult({ navigatedTo: router.currentRoute.value.fullPath })
        }
        const resolved = await resolveTargetYear(deps, input.year)
        if ('error' in resolved) return jsonToolResult(resolved, true)
        const query: Record<string, string> = {}
        if (routeName === 'import' && isServiceId(input.serviceId)) {
          query.service = input.serviceId
        }
        await router.push({ name: routeName, params: { year: resolved.year }, query })
        return jsonToolResult({ navigatedTo: router.currentRoute.value.fullPath })
      },
    },
  ]
}
