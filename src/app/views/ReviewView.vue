<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  accounts as defaultAccounts,
  buildPeriodTrialBalance,
  type TrialBalanceGranularity,
} from '../../domain/ledger/index.ts'
import { formatMoney } from '../../util/formatters.ts'
import SegmentedTabs, { type SegmentedTabOption } from '../components/SegmentedTabs.vue'
import TrialBalanceTable from '../components/ledger/TrialBalanceTable.vue'
import { useYearContext } from '../composables/useYearContext.ts'
import { defaultServiceId, getServiceDefinition, type ServiceId } from '../services.ts'

const props = withDefaults(defineProps<{
  year: number
  initialService?: ServiceId
}>(), {
  initialService: defaultServiceId,
})

const route = useRoute()
const router = useRouter()
const {
  activeData,
  loadFailed,
  enabledServiceIds,
  visibleServices,
} = useYearContext(() => props.year)

// --- 年度サマリー & ヘルスチェック ---
const serviceSalesBreakdown = computed(() =>
  visibleServices.value.map((svc) => {
    const journal = activeData.value?.services[svc.id]?.ledger.journal
    return {
      id: svc.id,
      label: svc.shortLabel,
      sales: journal?.closingBalances.sales ?? 0n,
    }
  }),
)

const totalSales = computed(() =>
  serviceSalesBreakdown.value.reduce((sum, s) => sum + s.sales, 0n),
)

const closingBalanceItems = computed(() => {
  const keys = [
    'receivable',
    'depositsHeld',
    'bankTransit',
    'bankReturnTransit',
    'advance',
    'settlementReceipts',
    'settlementPayments',
  ] as const
  const totals = new Map<string, { label: string; amount: bigint }>()
  for (const svc of visibleServices.value) {
    const journal = activeData.value?.services[svc.id]?.ledger.journal
    if (!journal) continue
    for (const key of keys) {
      const val = journal.closingBalances[key] ?? 0n
      if (val === 0n) continue
      const label = journal.accounts[key]?.name ?? defaultAccounts[key].name
      const prev = totals.get(key)
      totals.set(key, { label, amount: (prev?.amount ?? 0n) + val })
    }
  }
  return [...totals.entries()].map(([key, item]) => ({ key, ...item }))
})

const allIssues = computed(() =>
  visibleServices.value.flatMap((svc) => {
    const journal = activeData.value?.services[svc.id]?.ledger.journal
    return (journal?.issues ?? []).map(issue => ({
      serviceId: svc.id,
      serviceLabel: svc.label,
      ...issue,
    }))
  }),
)

// --- 期間別残高試算表 ---
const selectedService = ref<ServiceId>(
  enabledServiceIds.value.includes(props.initialService)
    ? props.initialService
    : (enabledServiceIds.value[0] ?? defaultServiceId),
)

watch(
  () => [props.initialService, enabledServiceIds.value] as const,
  ([next, enabled]) => {
    if (enabled.includes(next)) {
      selectedService.value = next
    } else if (!enabled.includes(selectedService.value) && enabled.length > 0) {
      selectedService.value = enabled[0]
    }
  },
)

const serviceOptions = computed<SegmentedTabOption<ServiceId>[]>(() =>
  visibleServices.value.map(svc => ({
    value: svc.id,
    label: svc.label,
    dotClass: `svc-${svc.id}`,
  })),
)

function selectService(serviceId: ServiceId): void {
  selectedService.value = serviceId
  const query = { ...route.query, service: serviceId }
  void router.replace({ name: 'review', params: { year: props.year }, query })
}

const activeServiceDef = computed(() => getServiceDefinition(selectedService.value))
const granularity = computed<TrialBalanceGranularity>(() =>
  selectedService.value === 'demaekan' ? 'half-month' : 'week',
)
const activeJournal = computed(() => {
  const data = activeData.value
  if (!data || data.loading) return null
  return data.services[selectedService.value]?.ledger.journal ?? null
})
const trialBalance = computed(() =>
  activeJournal.value ? buildPeriodTrialBalance(activeJournal.value, granularity.value) : null,
)
const showBankOutCol = computed(() => Boolean(trialBalance.value?.rows.some(r => r.bankOut !== 0n)))
const showAdvanceCol = computed(() =>
  Boolean(
    trialBalance.value && (
      trialBalance.value.opening.advance !== 0n
      || trialBalance.value.closing.advance !== 0n
      || trialBalance.value.rows.some(r => r.closing.advance !== 0n)
    ),
  ),
)
const showSpecialOtherCol = computed(() =>
  Boolean(
    trialBalance.value && (
      trialBalance.value.opening.settlementPayments !== 0n
      || trialBalance.value.opening.settlementReceipts !== 0n
      || trialBalance.value.closing.settlementPayments !== 0n
      || trialBalance.value.closing.settlementReceipts !== 0n
      || trialBalance.value.rows.some(r => r.closing.settlementPayments !== 0n || r.closing.settlementReceipts !== 0n)
    ),
  ),
)
</script>

<template>
  <section class="detail-layout review-layout" aria-labelledby="section-heading">
    <!-- 最上段：年度サマリー＆ヘルスチェック -->
    <section class="detail-panel summary-card" aria-label="年度サマリーとヘルスチェック">
      <div class="summary-card-head">
        <div>
          <h2 class="panel-title">年度サマリー＆ヘルスチェック</h2>
          <p class="panel-note">年間売上・12/31 期末残高・検算エラーの有無を確認します。</p>
        </div>
        <RouterLink class="mini-button" :to="{ name: 'ledger', params: { year } }">
          仕訳日記帳・元帳で詳しく監査する →
        </RouterLink>
      </div>

      <div class="kpi-grid">
        <div class="kpi-box">
          <span class="kpi-label">年間売上高（合計）</span>
          <strong class="kpi-value">{{ formatMoney(totalSales) }}<small class="kpi-unit">円</small></strong>
          <div v-if="totalSales > 0n" class="kpi-mix-bar" aria-hidden="true">
            <span
              v-for="s in serviceSalesBreakdown"
              :key="`mix-${s.id}`"
              class="kpi-mix-segment"
              :class="`svc-${s.id}`"
              :style="{ width: `${Number((s.sales * 1000n) / totalSales) / 10}%` }"
            />
          </div>
          <div v-if="serviceSalesBreakdown.length > 0" class="kpi-sub">
            <span v-for="s in serviceSalesBreakdown" :key="s.id" class="kpi-chip" :class="`svc-badge-${s.id}`">
              {{ s.label }}: {{ formatMoney(s.sales) }}円
            </span>
          </div>
        </div>

        <div class="kpi-box">
          <span class="kpi-label">12/31 期末残高（翌期繰越）</span>
          <div v-if="closingBalanceItems.length > 0" class="kpi-balances">
            <span v-for="item in closingBalanceItems" :key="item.key" class="kpi-chip">
              {{ item.label }}: <strong>{{ formatMoney(item.amount) }}円</strong>
            </span>
          </div>
          <strong v-else class="kpi-value muted-val">0円（未決済残高なし）</strong>
        </div>

        <div class="kpi-box" :class="{ 'has-error': allIssues.length > 0 }">
          <span class="kpi-label">要確認エラー</span>
          <strong class="kpi-value">
            <span v-if="allIssues.length > 0" class="status-pill error">⚠ {{ allIssues.length }}件</span>
            <span v-else class="status-pill ok">OK（エラー 0件）</span>
          </strong>
        </div>
      </div>

      <div v-if="allIssues.length > 0" class="callout error issue-callout" role="alert">
        <strong>要確認エラーが {{ allIssues.length }} 件あります</strong>
        <ul class="issues-list">
          <li v-for="(issue, idx) in allIssues" :key="idx">
            <span class="issue-service">[{{ issue.serviceLabel }}]</span>
            <span v-if="issue.date" class="mono">{{ issue.date }}</span>
            <span>{{ issue.message }}</span>
            <RouterLink
              class="text-link inline-link"
              :to="{ name: 'import', params: { year }, query: { service: issue.serviceId } }"
            >
              明細を確認 →
            </RouterLink>
          </li>
        </ul>
        <p class="error-hint">
          過入金や不整合が解消しない場合は、
          <RouterLink class="text-link inline-link" :to="{ name: 'settings', params: { year } }">
            2. 記帳ルール（前期繰越残高）
          </RouterLink>
          もあわせてご確認ください。
        </p>
      </div>
    </section>

    <!-- 期間別残高試算表 -->
    <div v-if="visibleServices.length === 0" class="detail-panel callout">
      利用サービスが未選択です。
      <RouterLink class="text-link inline-link" :to="{ name: 'import', params: { year } }">1. 明細を取り込む</RouterLink>
      からサービスを選択して明細を取り込んでください。
    </div>
    <div v-else-if="loadFailed" class="detail-panel" role="alert">帳簿を読み込めませんでした。</div>
    <div v-else-if="!trialBalance" class="detail-panel" role="status">残高試算表を作成中…</div>
    <div v-else class="detail-panel main-frame tb-main-card">
      <div class="tb-header-bar">
        <div class="tb-header-title">
          <span class="svc-dot" :class="`svc-${selectedService}`" aria-hidden="true" />
          <div>
            <h3 class="panel-title">{{ activeServiceDef.label }}・{{ granularity === 'half-month' ? '半月次残高試算表' : '週次残高試算表' }}</h3>
            <p class="panel-note">
              {{ granularity === 'week'
                ? '前週の週末売掛金が翌週の銀行入金で正しく回収されているか、および12/31の次期繰越残高を確認します。'
                : '半月ごとの報酬・現金・振込と、12/31の次期繰越残高を確認します。' }}
            </p>
          </div>
        </div>
        <SegmentedTabs
          v-if="visibleServices.length > 1"
          :model-value="selectedService"
          :options="serviceOptions"
          label="サービスの切り替え"
          @update:model-value="selectService"
        />
      </div>

      <TrialBalanceTable
        embedded
        :year="year"
        :service="selectedService"
        :granularity="granularity"
        :trial-balance="trialBalance"
        :show-bank-out-col="showBankOutCol"
        :show-advance-col="showAdvanceCol"
        :show-special-other-col="showSpecialOtherCol"
      />
    </div>

    <!-- 下部パイプラインフッター -->
    <footer class="pipeline-footer">
      <RouterLink class="button button-secondary" :to="{ name: 'settings', params: { year } }">
        ← 2. 記帳ルール
      </RouterLink>
      <RouterLink class="button" :to="{ name: 'export', params: { year } }">
        次へ：4. CSV 書き出し →
      </RouterLink>
    </footer>
  </section>
</template>

<style scoped>
.review-layout {
  display: grid;
  align-content: start;
  gap: .9rem;
}
.summary-card {
  display: grid;
  gap: .85rem;
}
.summary-card-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: .65rem 1rem;
}
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: .7rem;
}
.kpi-box {
  display: grid;
  align-content: start;
  gap: .45rem;
  padding: .85rem 1rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}
.kpi-box.has-error {
  border-color: var(--danger-border);
  background: var(--danger-bg);
}
.kpi-label { font-size: var(--text-xs); color: var(--muted); font-weight: 700; }
.kpi-value { font-size: var(--text-kpi); font-weight: 800; letter-spacing: -0.02em; line-height: 1.15; font-variant-numeric: tabular-nums; color: var(--ink); }
.kpi-unit { font-size: var(--text-xs); font-weight: 700; margin-inline-start: .2rem; }
.kpi-value.muted-val { font-size: var(--text-base); color: var(--muted); font-weight: 600; letter-spacing: 0; }
.kpi-mix-bar {
  display: flex;
  gap: 2px;
  height: .38rem;
  border-radius: var(--radius-pill);
  overflow: hidden;
  background: var(--surface-subtle);
}
.kpi-mix-segment.svc-uber { background: var(--svc-uber-dot); }
.kpi-mix-segment.svc-demaekan { background: var(--svc-dmc-dot); }
.kpi-mix-segment.svc-rocketnow { background: var(--svc-rkt-dot); }
.kpi-sub, .kpi-balances { display: flex; flex-wrap: wrap; gap: .35rem; }
.kpi-chip {
  padding: .15rem .55rem;
  border-radius: var(--radius-pill);
  background: var(--paper);
  border: 0;
  font-size: var(--text-2xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.issue-callout { display: grid; gap: .35rem; }
.issues-list { margin: 0; padding-inline-start: 1.2rem; display: grid; gap: .25rem; }
.issue-service { font-weight: 700; margin-inline-end: .35rem; }
.error-hint { margin: 0; }
.inline-link { min-height: auto; font-size: inherit; margin-inline-start: .35rem; }
.tb-main-card {
  display: grid;
  gap: .85rem;
}
.tb-header-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: .65rem 1rem;
  padding-bottom: .75rem;
  border-bottom: 1px solid var(--line);
}
.tb-header-title {
  display: flex;
  align-items: flex-start;
  gap: .5rem;
}
.tb-header-title .svc-dot {
  margin-top: .35rem;
}
.pipeline-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .65rem 1rem;
  padding-top: .35rem;
}
</style>
