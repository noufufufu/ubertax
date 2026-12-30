<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  buildAccountBalanceRows,
  buildMonthlyBalanceTrendRows,
  filterMergedEntriesByMonths,
  mergedAccountEntries,
  type AccountId,
  type JournalEntry,
  type LedgerBookSource,
} from '../../domain/ledger/index.ts'
import { formatMoney } from '../../util/formatters.ts'
import { calendarMonths, type CalendarMonth } from '../../util/periods.ts'
import AccountBalancesTable from '../components/ledger/AccountBalancesTable.vue'
import MonthlyTrendTable from '../components/ledger/MonthlyTrendTable.vue'
import LedgerIssues from '../components/LedgerIssues.vue'
import LedgerTable, { type LedgerRowGroup } from '../components/LedgerTable.vue'
import PeriodTabs, { type PeriodTabCounts } from '../components/PeriodTabs.vue'
import SegmentedTabs, { type SegmentedTabOption } from '../components/SegmentedTabs.vue'
import { useLedgerViewContext } from '../composables/useLedgerViewContext.ts'
import type { ServiceId } from '../services.ts'
import { getServiceTagsMap } from '../storage/yearsStorage.ts'

type InspectorTab = 'journal' | 'general'
type GeneralViewTab = 'ledger' | 'balances' | 'monthly'

const props = withDefaults(defineProps<{
  year: number
  initialTab?: InspectorTab
  month?: CalendarMonth | null
  serviceFilter?: ServiceId | 'all'
}>(), {
  initialTab: 'journal',
  month: null,
  serviceFilter: 'all',
})

const router = useRouter()
const {
  store,
  route,
  loadFailed,
  monthLabel,
  selectMonth,
  visibleServices,
  effectiveFilter,
  serviceFilterOptions,
  selectServiceFilter,
  activeBooks,
  chart,
  accounts,
  selectedMonths,
} = useLedgerViewContext({
  year: () => props.year,
  month: () => props.month,
  serviceFilter: () => props.serviceFilter,
})

const activeTab = ref<InspectorTab>(props.initialTab)
watch(() => props.initialTab, (next) => {
  activeTab.value = next
})

function selectInspectorTab(tab: InspectorTab): void {
  activeTab.value = tab
  const query = { ...route.query }
  if (tab === 'journal') delete query.tab
  else query.tab = tab
  void router.replace({ name: 'ledger', params: { year: props.year }, query })
}

const inspectorOptions: readonly SegmentedTabOption<InspectorTab>[] = [
  { value: 'journal', label: '仕訳日記帳' },
  { value: 'general', label: '総勘定元帳・月別推移' },
]

const generalView = ref<GeneralViewTab>('ledger')
const generalViewOptions: readonly SegmentedTabOption<GeneralViewTab>[] = [
  { value: 'ledger', label: '科目別元帳' },
  { value: 'balances', label: '科目残高一覧' },
  { value: 'monthly', label: '月別残高推移表' },
]

const decoratedServiceFilterOptions = computed<SegmentedTabOption<ServiceId | 'all'>[]>(() =>
  serviceFilterOptions.value.map(opt => ({
    ...opt,
    dotClass: opt.value === 'all' ? undefined : `svc-${opt.value}`,
  })),
)

const account = ref<AccountId>('receivable')
watch(accounts, (available) => {
  if (!available[account.value]) {
    account.value = 'receivable'
  }
})

const serviceTags = computed(() => getServiceTagsMap(store.years, props.year))

// --- 仕訳日記帳 ---
function collectJournalEntriesForMonths(months: readonly CalendarMonth[]): JournalEntry[] {
  if (activeBooks.value.length === 0) return []
  if (activeBooks.value.length === 1) {
    return activeBooks.value[0].book.journal.entriesForMonths(months)
  }
  const merged: JournalEntry[] = []
  for (const { book } of activeBooks.value) {
    merged.push(...book.journal.entriesForMonths(months))
  }
  return merged.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)
}

const issues = computed(() => {
  const all = []
  for (const { book } of activeBooks.value) {
    all.push(...book.journal.issues)
  }
  return all
})

const journalTabCounts = computed<PeriodTabCounts | undefined>(() => {
  if (activeBooks.value.length === 0) return undefined
  const counts: PeriodTabCounts = { annual: collectJournalEntriesForMonths(calendarMonths).length }
  for (const m of calendarMonths) {
    counts[m] = collectJournalEntriesForMonths([m]).length
  }
  return counts
})

const journalRowGroups = computed<LedgerRowGroup[]>(() => {
  if (activeBooks.value.length === 0) return []
  if (props.month !== null) {
    return [{ month: null, entries: collectJournalEntriesForMonths(selectedMonths.value) }]
  }
  const groups: LedgerRowGroup[] = selectedMonths.value
    .map(month => ({
      month,
      entries: collectJournalEntriesForMonths([month]),
    }))
    .filter(({ entries }) => entries.length > 0)
  return groups.length ? groups : [{ month: null, entries: [] }]
})

const journalEntryCount = computed(() =>
  journalRowGroups.value.reduce((total, g) => total + g.entries.length, 0),
)

// --- 総勘定元帳 ---
const bookSources = computed<LedgerBookSource[]>(() =>
  activeBooks.value.map(({ book }) => ({
    openingBalances: book.openingBalances,
    journal: book.journal,
  })),
)

const allAccountEntries = computed<JournalEntry[]>(() =>
  mergedAccountEntries(bookSources.value, account.value, chart.value),
)

function entriesForSelectedMonths(months: readonly CalendarMonth[]): JournalEntry[] {
  if (bookSources.value.length === 1) {
    return bookSources.value[0].journal.entriesForMonths(months, account.value)
  }
  return filterMergedEntriesByMonths(allAccountEntries.value, months)
}

const generalTabCounts = computed<PeriodTabCounts | undefined>(() => {
  if (bookSources.value.length === 0) return undefined
  const counts: PeriodTabCounts = { annual: entriesForSelectedMonths(calendarMonths).length }
  for (const m of calendarMonths) {
    counts[m] = entriesForSelectedMonths([m]).length
  }
  return counts
})

const generalRowGroups = computed<LedgerRowGroup[]>(() => {
  if (bookSources.value.length === 0) return []
  if (props.month !== null) {
    return [{ month: null, entries: entriesForSelectedMonths(selectedMonths.value) }]
  }
  const groups: LedgerRowGroup[] = selectedMonths.value
    .map(month => ({
      month,
      entries: entriesForSelectedMonths([month]),
    }))
    .filter(({ entries }) => entries.length > 0)
  return groups.length ? groups : [{ month: null, entries: [] }]
})

const generalEntryCount = computed(() =>
  generalRowGroups.value.reduce((total, g) => total + g.entries.length, 0),
)

const accountRows = computed(() => buildAccountBalanceRows(bookSources.value, chart.value, accounts.value))
const monthlyTrendRows = computed(() => buildMonthlyBalanceTrendRows(bookSources.value, chart.value, accounts.value))

function openAccountLedger(id: AccountId): void {
  account.value = id
  generalView.value = 'ledger'
}
</script>

<template>
  <section class="table-view ledger-inspector-view" aria-labelledby="section-heading">
    <header class="ledger-controls">
      <SegmentedTabs
        :model-value="activeTab"
        :options="inspectorOptions"
        label="帳簿表示の切り替え"
        @update:model-value="selectInspectorTab"
      />

      <SegmentedTabs
        v-if="visibleServices.length > 1"
        :model-value="effectiveFilter"
        :options="decoratedServiceFilterOptions"
        label="サービスで絞り込み"
        @update:model-value="selectServiceFilter"
      />

      <template v-if="activeTab === 'general'">
        <SegmentedTabs
          v-model="generalView"
          :options="generalViewOptions"
          label="総勘定元帳の表示モード"
        />

        <label v-if="generalView === 'ledger'" class="ledger-select">
          勘定科目
          <select v-model="account">
            <option v-for="(item, id) in accounts" :key="id" :value="id">{{ item?.name }}</option>
          </select>
        </label>
      </template>
    </header>

    <div class="main-frame ledger-main-card">
      <!-- 仕訳日記帳 -->
      <PeriodTabs
        v-if="activeTab === 'journal'"
        :month="month"
        :counts="journalTabCounts"
        @select="selectMonth"
      >
        <p v-if="loadFailed" class="ledger-message" role="alert">帳簿を読み込めませんでした。</p>
        <p v-else-if="visibleServices.length === 0" class="ledger-message">
          利用サービスが未選択です。
          <RouterLink class="text-link inline-link" :to="{ name: 'import', params: { year } }">1. 明細を取り込む</RouterLink>
          からサービスを選択してください。
        </p>
        <p v-else-if="activeBooks.length === 0" class="ledger-message" role="status">帳簿を作成中…</p>
        <template v-else>
          <LedgerIssues :issues="issues" />
          <LedgerTable
            :row-groups="journalRowGroups"
            :accounts="accounts"
            :account-view="false"
            account="receivable"
            :month="month"
            :service-tags="serviceTags"
            exclude-bank-from-export
          />
        </template>
        <footer class="sheet-status" role="status">
          <span>表示範囲 {{ monthLabel }}</span>
          <span v-if="activeBooks.length > 0 && !loadFailed">仕訳 {{ formatMoney(journalEntryCount) }}件</span>
          <span>金額単位：円</span>
        </footer>
      </PeriodTabs>

      <!-- 総勘定元帳・月別推移 -->
      <template v-else>
        <PeriodTabs
          v-if="generalView === 'ledger'"
          :month="month"
          :counts="generalTabCounts"
          @select="selectMonth"
        >
          <p v-if="loadFailed" class="ledger-message" role="alert">総勘定元帳を読み込めませんでした。</p>
          <p v-else-if="activeBooks.length === 0" class="ledger-message" role="status">総勘定元帳を作成中…</p>
          <LedgerTable
            v-else
            :row-groups="generalRowGroups"
            :accounts="accounts"
            :account-view="true"
            :account="account"
            :month="month"
            :service-tags="serviceTags"
            exclude-bank-from-export
          />
          <footer class="sheet-status" role="status">
            <span>表示範囲 {{ monthLabel }}</span>
            <span>科目 {{ accounts[account]?.name }}</span>
            <span v-if="activeBooks.length > 0 && !loadFailed">仕訳 {{ formatMoney(generalEntryCount) }}件</span>
            <span>金額単位：円</span>
          </footer>
        </PeriodTabs>

        <div v-else-if="generalView === 'balances'" class="summary-sheet">
          <section class="table-panel summary-panel" aria-label="科目残高一覧">
            <p v-if="loadFailed" class="ledger-message" role="alert">総勘定元帳を読み込めませんでした。</p>
            <p v-else-if="activeBooks.length === 0" class="ledger-message" role="status">総勘定元帳を作成中…</p>
            <AccountBalancesTable v-else :rows="accountRows" @open-account="openAccountLedger" />
            <footer class="sheet-status" role="status">
              <span>科目数 {{ formatMoney(accountRows.length) }}件</span>
              <span>金額単位：円</span>
            </footer>
          </section>
        </div>

        <div v-else class="summary-sheet">
          <section class="table-panel summary-panel" aria-label="月別残高推移表">
            <p v-if="loadFailed" class="ledger-message" role="alert">総勘定元帳を読み込めませんでした。</p>
            <p v-else-if="activeBooks.length === 0" class="ledger-message" role="status">総勘定元帳を作成中…</p>
            <MonthlyTrendTable v-else :rows="monthlyTrendRows" @open-account="openAccountLedger" />
            <footer class="sheet-status" role="status">
              <span>科目数 {{ formatMoney(monthlyTrendRows.length) }}件</span>
              <span>金額単位：円</span>
            </footer>
          </section>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.ledger-inspector-view {
  grid-template-rows: auto minmax(0, 1fr);
  gap: .75rem;
  background: transparent;
}
.ledger-controls { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem 1rem; }
.ledger-select { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; color: var(--muted); font-weight: 600; }
.ledger-select select {
  padding: .3rem .75rem;
  min-height: 2rem;
  background: var(--paper);
  color: var(--ink);
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
}
.ledger-main-card {
  min-block-size: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  overflow: clip;
}
.ledger-message { margin: 0; padding: .6rem .65rem; color: var(--muted); }
.inline-link { min-height: auto; font-size: inherit; }
.summary-sheet {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: .65rem;
}
.summary-panel {
  flex: 1;
  padding: clamp(.45rem, 1.25vw, .9rem);
  border: 0;
  border-radius: 0;
  background: var(--paper);
}
</style>
