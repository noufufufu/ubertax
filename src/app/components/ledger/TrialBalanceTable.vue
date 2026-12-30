<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  PeriodTrialBalance,
  PeriodTrialBalanceRow,
  TrialBalanceGranularity,
} from '../../../domain/ledger/index.ts'
import { formatMoney } from '../../../util/formatters.ts'
import type { ServiceId } from '../../services.ts'

const props = withDefaults(defineProps<{
  year: number
  service: ServiceId
  granularity: TrialBalanceGranularity
  trialBalance: PeriodTrialBalance
  showBankOutCol: boolean
  showAdvanceCol: boolean
  showSpecialOtherCol: boolean
  embedded?: boolean
}>(), {
  embedded: false,
})

const highlightOnly = ref(false)

const displayedRows = computed<readonly PeriodTrialBalanceRow[]>(() => {
  const rows = props.trialBalance.rows
  if (!highlightOnly.value) return rows
  return rows.filter((row, idx) =>
    row.hasAlert || row.hasSpecialBalance || idx === rows.length - 1,
  )
})

const lastRowKey = computed(() => {
  const rows = props.trialBalance.rows
  return rows.length > 0 ? rows[rows.length - 1].key : ''
})

function moneyOrDash(amount: bigint): string {
  return amount === 0n ? '—' : `${formatMoney(amount)}円`
}

function balanceText(amount: bigint): string {
  return `${formatMoney(amount)}円`
}

function journalLinkForRow(row: PeriodTrialBalanceRow) {
  const monthNum = Number(row.endDate.slice(5, 7))
  const query: Record<string, string | number> = { tab: 'journal', service: props.service }
  if (monthNum >= 1 && monthNum <= 12) query.month = monthNum
  return { name: 'ledger', params: { year: props.year }, query }
}
</script>

<template>
  <section :class="embedded ? 'table-panel embedded' : 'detail-panel table-panel'" aria-label="期間別残高試算表">
    <header class="table-toolbar">
      <div class="toolbar-info">
        <strong>{{ granularity === 'week' ? '週ごとの精算・残高推移' : '半月ごとの精算・残高推移' }}</strong>
        <span class="toolbar-count">全 {{ trialBalance.rows.length }} 期間</span>
      </div>
      <label class="filter-toggle">
        <input v-model="highlightOnly" type="checkbox">
        <span>注目行のみ表示（エラー・特殊残高・期末）</span>
      </label>
    </header>

    <p v-if="trialBalance.rows.length === 0" class="empty-note">
      この年度の仕訳データはありません。
    </p>

    <div v-else class="table-wrap">
      <table class="sheet-table tb-table">
        <thead>
          <tr>
            <th scope="col">期間</th>
            <th scope="col" class="num">{{ granularity === 'week' ? '前週繰越(売掛)' : '前期繰越(売掛)' }}</th>
            <th scope="col" class="num">売上</th>
            <th scope="col" class="num">現金</th>
            <th scope="col" class="num">銀行入金</th>
            <th v-if="showBankOutCol" scope="col" class="num">銀行出金</th>
            <th scope="col" class="num">売掛金 残高</th>
            <th scope="col" class="num">預り金 残高</th>
            <th v-if="showAdvanceCol" scope="col" class="num">仮払金 残高</th>
            <th v-if="showSpecialOtherCol" scope="col" class="num">留保・仮受</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in displayedRows"
            :key="row.key"
            :class="{
              'row-alert': row.hasAlert,
              'row-special': !row.hasAlert && row.hasSpecialBalance,
              'row-final': row.key === lastRowKey,
            }"
          >
            <td class="period-col">
              <RouterLink
                class="period-link"
                :to="journalLinkForRow(row)"
                :title="`${row.label} の仕訳日記帳を開く`"
              >
                {{ row.label }}
              </RouterLink>
              <span v-if="row.hasAlert" class="mini-tag danger">要確認</span>
              <span v-else-if="row.hasSpecialBalance" class="mini-tag warn">残高あり</span>
              <span v-if="row.key === lastRowKey" class="mini-tag accent">期末</span>
            </td>
            <td class="num mono muted">{{ moneyOrDash(row.opening.receivable) }}</td>
            <td class="num mono">{{ moneyOrDash(row.sales) }}</td>
            <td class="num mono">{{ moneyOrDash(row.cashDelta) }}</td>
            <td class="num mono">{{ moneyOrDash(row.bankIn) }}</td>
            <td v-if="showBankOutCol" class="num mono">{{ moneyOrDash(row.bankOut) }}</td>
            <td class="num mono strong">{{ balanceText(row.closing.receivable) }}</td>
            <td class="num mono" :class="{ warn: row.closing.depositsHeld !== 0n }">
              {{ moneyOrDash(row.closing.depositsHeld) }}
            </td>
            <td v-if="showAdvanceCol" class="num mono" :class="{ warn: row.closing.advance !== 0n }">
              {{ moneyOrDash(row.closing.advance) }}
            </td>
            <td v-if="showSpecialOtherCol" class="num mono" :class="{ danger: row.closing.settlementReceipts !== 0n }">
              {{ moneyOrDash(row.closing.settlementPayments + row.closing.settlementReceipts) }}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="row-summary">
            <th scope="row" class="period-col">
              <span>年間合計・期末残高</span>
            </th>
            <td class="num mono muted" title="期首残高（1/1 時点の売掛金）">
              {{ balanceText(trialBalance.opening.receivable) }}
            </td>
            <td class="num mono strong">{{ balanceText(trialBalance.totals.sales) }}</td>
            <td class="num mono">{{ balanceText(trialBalance.totals.cashDelta) }}</td>
            <td class="num mono">{{ balanceText(trialBalance.totals.bankIn) }}</td>
            <td v-if="showBankOutCol" class="num mono">{{ moneyOrDash(trialBalance.totals.bankOut) }}</td>
            <td class="num mono strong">{{ balanceText(trialBalance.closing.receivable) }}</td>
            <td class="num mono" :class="{ warn: trialBalance.closing.depositsHeld !== 0n }">
              {{ balanceText(trialBalance.closing.depositsHeld) }}
            </td>
            <td v-if="showAdvanceCol" class="num mono" :class="{ warn: trialBalance.closing.advance !== 0n }">
              {{ balanceText(trialBalance.closing.advance) }}
            </td>
            <td
              v-if="showSpecialOtherCol"
              class="num mono"
              :class="{
                danger: trialBalance.closing.settlementReceipts !== 0n,
                warn: trialBalance.closing.settlementReceipts === 0n && trialBalance.closing.settlementPayments !== 0n,
              }"
            >
              {{ balanceText(trialBalance.closing.settlementPayments + trialBalance.closing.settlementReceipts) }}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>

    <footer v-if="trialBalance.rows.length > 0" class="tb-footnote">
      <div v-if="trialBalance.totals.transferFee !== 0n || trialBalance.closing.bankTransit !== 0n" class="tb-footnote-metrics">
        <span v-if="trialBalance.totals.transferFee !== 0n">
          支払手数料（年間）：<strong class="mono">{{ balanceText(trialBalance.totals.transferFee) }}</strong>
        </span>
        <span v-if="trialBalance.closing.bankTransit !== 0n">
          期末 未収入金（振込待ち）：<strong class="mono">{{ balanceText(trialBalance.closing.bankTransit) }}</strong>
        </span>
      </div>
      <p class="tb-footnote-hint">
        ※ 期末売掛金は、翌年1月の最初の銀行入金額と一致するか目安にしてください。
      </p>
    </footer>
  </section>
</template>

<style scoped>
.table-panel { display: grid; gap: .7rem; }
.table-toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .5rem .75rem;
}
.toolbar-info { display: flex; align-items: baseline; gap: .55rem; }
.toolbar-count { font-size: .82rem; color: var(--muted); }
.filter-toggle {
  display: inline-flex;
  align-items: center;
  gap: .4rem;
  font-size: .84rem;
  color: var(--ink);
  cursor: pointer;
}
.table-wrap {
  max-block-size: min(65dvh, 40rem);
  overflow: auto;
  overscroll-behavior: contain;
}
.tb-table { min-width: 46rem; }
.tb-table th, .tb-table td { white-space: nowrap; }
.tb-table thead { position: sticky; inset-block-start: 0; z-index: 2; }
.tb-table thead th { box-shadow: inset 0 -1px var(--line); }
.tb-table tfoot { position: sticky; inset-block-end: 0; z-index: 2; }
.row-summary th,
.row-summary td {
  border-top: 0;
  background: var(--surface-tint);
  color: var(--ink);
  box-shadow: inset 0 2px var(--control-border);
  font-weight: 700;
}
.row-summary th { text-align: start; font-weight: 700; }
.row-summary td.strong { color: var(--accent-dark); }
.tb-footnote {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .35rem 1rem;
  padding-top: .5rem;
  border-top: 1px solid var(--line);
  font-size: var(--text-xs);
  color: var(--muted);
}
.tb-footnote-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: .35rem 1rem;
  color: var(--ink);
}
.tb-footnote-hint { margin: 0; }
.period-col { display: flex; align-items: center; gap: .35rem; }
.period-link { font-weight: 600; color: inherit; text-decoration: none; }
.period-link:hover { color: var(--accent); text-decoration: underline; text-underline-offset: .2em; }
.mini-tag {
  display: inline-block;
  padding: .05rem .38rem;
  border-radius: 999px;
  font-size: .7rem;
  font-weight: 700;
}
.mini-tag.accent { background: var(--accent-soft); color: var(--accent-dark); }
.mini-tag.warn { background: var(--warning-bg); color: var(--warning-text); }
.mini-tag.danger { background: var(--danger-bg); color: var(--danger-dark); }
.row-special td { background: color-mix(in srgb, var(--warning-bg) 45%, var(--paper)); }
.row-alert td { background: color-mix(in srgb, var(--danger-bg) 55%, var(--paper)); }
.row-final td {
  background: color-mix(in srgb, var(--accent-soft) 50%, var(--paper));
  font-weight: 650;
}
.mono { font-variant-numeric: tabular-nums; }
.strong { font-weight: 700; }
.muted { color: var(--muted); }
.warn { color: var(--warning-text); font-weight: 700; }
.danger { color: var(--danger-dark); font-weight: 700; }
.empty-note { margin: 0; font-size: var(--text-base); color: var(--muted); }
</style>
