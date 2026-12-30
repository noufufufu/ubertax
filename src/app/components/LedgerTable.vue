<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AccountId, JournalEntry, LedgerAccountsMap } from '../../domain/ledger/index.ts'
import { formatMoney, shortDate } from '../../util/formatters.ts'
import { periods, type CalendarMonth } from '../../util/periods.ts'
import { useVirtualRows } from '../composables/useVirtualRows.ts'

export interface LedgerRowGroup {
  month: CalendarMonth | null
  entries: JournalEntry[]
}

const props = withDefaults(defineProps<{
  rowGroups: readonly LedgerRowGroup[]
  accounts: LedgerAccountsMap
  accountView: boolean
  account: AccountId
  month: CalendarMonth | null
  excludeBankFromExport?: boolean
  serviceTags?: Readonly<Record<string, string>>
}>(), {
  excludeBankFromExport: false,
})

const BANK_EXCLUDED_TOOLTIP = '銀行取引を書き出さない設定のため会計ソフト向けCSVには含まれませんが、帳簿上は存在するため残高照合用に表示しています。'

function isBankAccount(id: AccountId): boolean {
  return id === 'bank' || id === 'bankIn' || id === 'bankOut'
}

function isBankExcluded(entry: JournalEntry): boolean {
  if (!props.excludeBankFromExport) return false
  return entry.debit.some(l => isBankAccount(l.account)) || entry.credit.some(l => isBankAccount(l.account))
}

type FlatLedgerRow =
  | { kind: 'month'; key: string; month: CalendarMonth; count: number }
  | { kind: 'empty'; key: string }
  | { kind: 'entry'; key: string; entry: JournalEntry; bankExcluded: boolean; lineCount: number }

const flatRows = computed<FlatLedgerRow[]>(() => {
  const rows: FlatLedgerRow[] = []
  for (const group of props.rowGroups) {
    if (group.month !== null) {
      rows.push({
        kind: 'month',
        key: `m-${group.month}`,
        month: group.month,
        count: group.entries.length,
      })
    }
    if (!group.entries.length) {
      rows.push({ kind: 'empty', key: `e-${group.month ?? 'all'}` })
      continue
    }
    for (const entry of group.entries) {
      rows.push({
        kind: 'entry',
        key: `j-${entry.seq}`,
        entry,
        bankExcluded: isBankExcluded(entry),
        lineCount: Math.max(entry.debit.length, entry.credit.length, 1),
      })
    }
  }
  return rows
})

const scrollRef = ref<HTMLElement | null>(null)
const colCount = computed(() => (props.accountView ? 7 : 6))

const { visibleItems, topSpacer, bottomSpacer, resetScroll } = useVirtualRows({
  containerRef: scrollRef,
  items: flatRows,
  estimateHeight: (row) => {
    if (row.kind !== 'entry') return 33
    return 14 + row.lineCount * 19
  },
  overscan: 18,
})

watch(
  () => [props.month, props.account, props.accountView],
  () => {
    resetScroll()
  },
)

function accountName(id: AccountId): string {
  return props.accounts[id]?.name ?? id
}

function serviceTagOf(entry: JournalEntry): string {
  if (!entry.serviceId || !props.serviceTags) return ''
  return props.serviceTags[entry.serviceId]?.trim() ?? ''
}
</script>

<template>
  <div ref="scrollRef" class="table-scroll" role="region" aria-label="仕訳一覧" tabindex="0">
    <table class="ledger-table sheet-table" :aria-label="accountView ? `${accountName(account)}の総勘定元帳` : '仕訳日記帳'">
      <colgroup>
        <col class="col-date">
        <col class="col-account">
        <col class="col-amount">
        <col class="col-account">
        <col class="col-amount">
        <col v-if="accountView" class="col-balance">
        <col class="col-description">
      </colgroup>
      <thead>
        <tr>
          <th scope="col" class="ledger-date" aria-sort="ascending">
            日付
          </th>
          <th scope="col" class="ledger-account">借方科目</th>
          <th scope="col" class="ledger-amount">借方金額</th>
          <th scope="col" class="ledger-account ledger-credit">貸方科目</th>
          <th scope="col" class="ledger-amount">貸方金額</th>
          <th v-if="accountView" scope="col" class="ledger-amount ledger-balance">残高</th>
          <th scope="col" class="ledger-description">摘要</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="topSpacer > 0" class="virtual-spacer" aria-hidden="true">
          <td :colspan="colCount" :style="{ height: `${topSpacer}px` }" />
        </tr>

        <template v-for="row in visibleItems" :key="row.key">
          <tr v-if="row.kind === 'month'" class="ledger-month">
            <th scope="rowgroup" :colspan="colCount">
              {{ periods[row.month - 1] }}<span>{{ formatMoney(row.count) }}件</span>
            </th>
          </tr>

          <tr v-else-if="row.kind === 'empty'">
            <td class="ledger-empty" :colspan="colCount">
              {{ accountView ? 'この科目の仕訳はありません。' : '仕訳はありません。' }}
            </td>
          </tr>

          <tr
            v-else
            class="ledger-entry"
            :class="{ 'bank-excluded': row.bankExcluded }"
            :title="row.bankExcluded ? BANK_EXCLUDED_TOOLTIP : undefined"
          >
            <td class="ledger-date">
              <time :datetime="row.entry.date">{{ shortDate(row.entry.date) }}</time>
              <template v-if="row.entry.periodEnd">～<time :datetime="row.entry.periodEnd">{{ shortDate(row.entry.periodEnd) }}</time></template>
            </td>
            <template v-for="side in (['debit', 'credit'] as const)" :key="side">
              <td :class="{ 'ledger-credit': side === 'credit' }">
                <div
                  v-for="(line, lineIndex) in row.entry[side]"
                  :key="`${side}-${line.account}-${lineIndex}`"
                  :class="{ 'selected-account': accountView && line.account === account }"
                >
                  {{ accountName(line.account) }}
                </div>
              </td>
              <td class="ledger-amount">
                <div v-for="(line, lineIndex) in row.entry[side]" :key="`${side}-amt-${line.account}-${lineIndex}`">
                  {{ formatMoney(line.amount) }}
                </div>
              </td>
            </template>
            <td
              v-if="accountView"
              class="ledger-amount ledger-balance"
              :class="{ 'zero-balance': row.entry.balancesAfter[account] === 0n }"
            >
              {{ formatMoney(row.entry.balancesAfter[account] ?? 0n) }}
            </td>
            <td class="ledger-description" :title="row.entry.description">
              <span
                v-if="serviceTagOf(row.entry)"
                class="ledger-service-badge"
                :class="row.entry.serviceId ? `svc-badge-${row.entry.serviceId}` : undefined"
              >{{ serviceTagOf(row.entry) }}</span>
              {{ row.entry.description }}
              <span v-if="row.entry.needsReview" class="ledger-review">要確認</span>
              <span
                v-if="row.bankExcluded"
                class="ledger-excluded-badge"
                :title="BANK_EXCLUDED_TOOLTIP"
              >
                書き出し対象外
              </span>
            </td>
          </tr>
        </template>

        <tr v-if="bottomSpacer > 0" class="virtual-spacer" aria-hidden="true">
          <td :colspan="colCount" :style="{ height: `${bottomSpacer}px` }" />
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.ledger-review { margin-inline-start: .4rem; color: var(--warning-text); font-size: .8em; font-weight: 700; }
.ledger-service-badge {
  display: inline-block;
  margin-inline-end: .45rem;
  padding: .1rem .55rem;
  border-radius: var(--radius-pill);
  font-size: var(--text-2xs);
  font-weight: 700;
  vertical-align: baseline;
}
.ledger-service-badge:not([class*='svc-badge-']) {
  background: var(--surface-subtle);
  color: var(--ink);
}
.ledger-table { table-layout: fixed; width: 100%; min-width: 52rem; }
.col-date { width: 8.2rem; }
.col-account { width: 7.4rem; }
.col-amount { width: 6.6rem; }
.col-balance { width: 7.2rem; }
.col-description { width: auto; }
.ledger-table td, .ledger-table th { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ledger-table .ledger-date { text-align: center; font-variant-numeric: tabular-nums; }
.ledger-table .ledger-amount { text-align: end; font-variant-numeric: tabular-nums; }
.ledger-table :is(.ledger-credit, .ledger-balance) { border-inline-start: 1px solid var(--line); }
.ledger-month th { background: var(--surface-tint); color: var(--ink); font-size: var(--text-xs); font-weight: 700; text-align: start; }
.ledger-month span { margin-inline-start: .75rem; font-weight: 400; color: var(--muted); }
.ledger-table .ledger-empty { color: var(--muted); }
.selected-account, .ledger-balance { font-weight: 700; }
.ledger-balance.zero-balance { background: var(--ok-bg); color: var(--ok-text); }
.ledger-entry.bank-excluded {
  background: color-mix(in srgb, var(--surface-subtle) 85%, transparent);
  color: var(--muted);
  opacity: .68;
}
.ledger-entry.bank-excluded:hover {
  opacity: .92;
}
.ledger-excluded-badge {
  display: inline-block;
  margin-inline-start: .45rem;
  padding: .05rem .35rem;
  border: 1px dashed var(--line);
  border-radius: .25rem;
  font-size: var(--text-2xs);
  color: var(--muted);
  cursor: help;
}
.virtual-spacer td {
  padding: 0 !important;
  border: 0 !important;
  background: transparent !important;
}
</style>
