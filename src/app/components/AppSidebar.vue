<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { initialCommonLedgerSettings } from '../../domain/ledger/index.ts'
import { calendarMonths } from '../../util/periods.ts'
import { useYearContext } from '../composables/useYearContext.ts'
import { getServiceDefinition } from '../services.ts'
import { getMonthExportFreshness } from '../storage/workflowStorage.ts'
import { getServiceSettings } from '../storage/yearsStorage.ts'

defineProps<{
  collapsed: boolean
}>()

const emit = defineEmits<{
  toggle: []
}>()

const route = useRoute()
const router = useRouter()

const activeYear = computed(() => {
  const paramYear = typeof route.params.year === 'string' ? Number(route.params.year) : null
  if (paramYear && store.years.list.includes(paramYear)) return paramYear
  return store.years.selected ?? store.years.list[0] ?? null
})

const {
  store,
  activeData,
  enabledServiceIds,
  commonLedgerSettings,
  bankSettings,
  workflow,
  suiteSummary,
} = useYearContext(() => activeYear.value ?? 0)

function onYearChange(event: Event): void {
  const nextYear = Number((event.target as HTMLSelectElement).value)
  if (!Number.isInteger(nextYear) || !store.years.list.includes(nextYear)) return
  void store.selectYear(nextYear)
  const rName = String(route.name ?? '')
  if (route.params.year && rName !== 'years' && rName !== 'home') {
    void router.push({ name: rName, params: { ...route.params, year: nextYear }, query: route.query })
  } else {
    void router.push({ name: 'import', params: { year: nextYear } })
  }
}

type PillTone = 'ok' | 'pending' | 'error' | 'muted'

interface StepNavItem {
  step: number
  key: 'import' | 'settings' | 'review' | 'export'
  label: string
  to?: RouteLocationRaw
  active: boolean
  badgeText?: string
  badgeTone?: PillTone
}

const importStatusPill = computed<{ text: string; tone: PillTone }>(() => {
  if (!activeYear.value || enabledServiceIds.value.length === 0) {
    return { text: '未選択', tone: 'muted' }
  }
  const allMissingZero = enabledServiceIds.value.every(
    sid => (suiteSummary.value.services[sid]?.missingMonthsCount ?? 12) === 0,
  )
  if (allMissingZero) {
    return { text: '完了', tone: 'ok' }
  }
  return { text: '取込中', tone: 'pending' }
})

const isCustomLedgerRule = computed(() => {
  if (!activeYear.value) return false
  const defaults = initialCommonLedgerSettings()
  const c = commonLedgerSettings.value
  if (Object.values(c.accountNames).some(v => Boolean(v && v.trim()))) return true
  if (c.descriptionTag !== defaults.descriptionTag) return true
  if (!bankSettings.value.useIntermediateAccount) return true
  for (const sid of enabledServiceIds.value) {
    const s = getServiceSettings(store.years, activeYear.value, sid)
    if (s.omitCashOffsetAsCashSale) return true
    if (sid === 'uber' && s.uberPdfYearBoundaryMode === 'closing-date') return true
    if (s.descriptionTag !== getServiceDefinition(sid).defaultTag) return true
  }
  return false
})

const totalLedgerIssues = computed(() => {
  if (!activeYear.value) return 0
  let sum = 0
  for (const sid of enabledServiceIds.value) {
    sum += suiteSummary.value.services[sid]?.ledgerIssueCount ?? 0
  }
  return sum
})

const exportStatusPill = computed<{ text: string; tone: PillTone }>(() => {
  const wf = workflow.value
  if (!wf) return { text: '未出力', tone: 'muted' }
  const exportedMonths = calendarMonths.filter(m => (wf.exportedAt[m] ?? 0) > 0)
  if (exportedMonths.length === 0) return { text: '未出力', tone: 'muted' }
  const hasStale = exportedMonths.some(m => getMonthExportFreshness(wf, m).status === 'stale')
  return hasStale
    ? { text: '更新あり', tone: 'pending' }
    : { text: '出力済', tone: 'ok' }
})

const pipelineSteps = computed<StepNavItem[]>(() => {
  const year = activeYear.value
  const rName = String(route.name ?? '')
  return [
    {
      step: 1,
      key: 'import',
      label: '明細を取り込む',
      to: year ? { name: 'import', params: { year } } : undefined,
      active: rName === 'import',
      badgeText: importStatusPill.value.text,
      badgeTone: importStatusPill.value.tone,
    },
    {
      step: 2,
      key: 'settings',
      label: '記帳ルール',
      to: year ? { name: 'settings', params: { year } } : undefined,
      active: rName === 'settings',
      badgeText: isCustomLedgerRule.value ? 'カスタム' : '標準',
      badgeTone: isCustomLedgerRule.value ? 'pending' : 'muted',
    },
    {
      step: 3,
      key: 'review',
      label: '残高・銀行確認',
      to: year ? { name: 'review', params: { year } } : undefined,
      active: rName === 'review',
      badgeText: totalLedgerIssues.value > 0 ? `⚠ ${totalLedgerIssues.value}件` : 'OK',
      badgeTone: totalLedgerIssues.value > 0 ? 'error' : 'ok',
    },
    {
      step: 4,
      key: 'export',
      label: 'CSV 書き出し',
      to: year ? { name: 'export', params: { year } } : undefined,
      active: rName === 'export',
      badgeText: exportStatusPill.value.text,
      badgeTone: exportStatusPill.value.tone,
    },
  ]
})

const customJournalCount = computed(() =>
  activeData.value?.year === activeYear.value
    ? (activeData.value?.customJournalEntries?.length ?? 0)
    : 0,
)

interface SubToolItem {
  key: string
  label: string
  shortLabel: string
  to?: RouteLocationRaw
  active: boolean
  badgeText?: string
}

const subTools = computed<SubToolItem[]>(() => {
  const year = activeYear.value
  const rName = String(route.name ?? '')
  return [
    {
      key: 'custom-journal',
      label: '追加仕訳（CSV相乗り）',
      shortLabel: '追',
      to: year ? { name: 'custom-journal', params: { year } } : undefined,
      active: rName === 'custom-journal',
      badgeText: customJournalCount.value > 0 ? `${customJournalCount.value}` : undefined,
    },
    {
      key: 'ledger',
      label: '仕訳日記帳・元帳',
      shortLabel: '帳',
      to: year ? { name: 'ledger', params: { year } } : undefined,
      active: rName === 'ledger',
    },
    {
      key: 'years',
      label: '年度・バックアップ',
      shortLabel: '年',
      to: { name: 'years' },
      active: rName === 'years',
    },
  ]
})
</script>

<template>
  <aside class="sidebar" :class="{ collapsed }" aria-label="メインナビゲーション">
    <div class="sidebar-top">
      <div v-if="!collapsed" class="sidebar-brand-wrap">
        <span class="sidebar-brand-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <circle cx="6" cy="17" r="3" />
            <circle cx="18" cy="17" r="3" />
            <path d="M9 17h6M5 14h6l3-6h3m-9 0h-4v4h4V8z" />
          </svg>
        </span>
        <span class="sidebar-brand">Uber Tax</span>
        <label v-if="store.years.list.length > 0" class="year-select-wrap">
          <span class="sr-only">表示年度の切り替え</span>
          <select
            class="year-select"
            :value="activeYear ?? ''"
            aria-label="表示年度の切り替え"
            @change="onYearChange"
          >
            <option v-for="y in store.years.list" :key="y" :value="y">{{ y }}年度</option>
          </select>
        </label>
      </div>
      <button
        class="sidebar-toggle"
        type="button"
        :aria-expanded="!collapsed"
        :aria-label="collapsed ? 'サイドバーを開く' : 'サイドバーを折りたたむ'"
        @click="emit('toggle')"
      >
        {{ collapsed ? '»' : '«' }}
      </button>
    </div>

    <nav class="sidebar-nav">
      <section class="nav-section" aria-label="確定申告の手順">
        <h2 v-if="!collapsed" class="nav-section-title">確定申告の手順</h2>
        <ul class="nav-list">
          <li v-for="item in pipelineSteps" :key="item.key">
            <RouterLink
              v-if="item.to"
              :to="item.to"
              class="nav-link step-link"
              :class="{ active: item.active }"
              :title="collapsed ? `${item.step}. ${item.label}` : undefined"
            >
              <span class="step-main">
                <span class="step-num" aria-hidden="true">{{ item.step }}</span>
                <span v-if="!collapsed" class="nav-text">{{ item.label }}</span>
              </span>
              <span
                v-if="!collapsed && item.badgeText"
                class="status-pill nav-pill"
                :class="item.badgeTone ?? 'muted'"
              >
                {{ item.badgeText }}
              </span>
            </RouterLink>
            <span
              v-else
              class="nav-link step-link disabled"
              aria-disabled="true"
              :title="collapsed ? `${item.step}. ${item.label}` : '年度を作成してください'"
            >
              <span class="step-main">
                <span class="step-num" aria-hidden="true">{{ item.step }}</span>
                <span v-if="!collapsed" class="nav-text">{{ item.label }}</span>
              </span>
            </span>
          </li>
        </ul>
      </section>

      <section class="nav-section section-block" aria-label="詳細・補助ツール">
        <h2 v-if="!collapsed" class="nav-section-title">詳細・補助ツール</h2>
        <ul class="nav-list">
          <li v-for="tool in subTools" :key="tool.key">
            <RouterLink
              v-if="tool.to"
              :to="tool.to"
              class="nav-link tool-link"
              :class="{ active: tool.active }"
              :title="collapsed ? tool.label : undefined"
            >
              <span class="nav-text">{{ collapsed ? tool.shortLabel : tool.label }}</span>
              <span v-if="!collapsed && tool.badgeText" class="status-pill nav-pill muted">
                {{ tool.badgeText }}
              </span>
            </RouterLink>
            <span
              v-else
              class="nav-link tool-link disabled"
              aria-disabled="true"
              :title="collapsed ? tool.label : '年度を作成してください'"
            >
              <span class="nav-text">{{ collapsed ? tool.shortLabel : tool.label }}</span>
            </span>
          </li>
        </ul>
      </section>
    </nav>

    <div v-if="!collapsed" class="sidebar-footer">
      <span class="sidebar-footer-dot" aria-hidden="true" />
      <span>ローカル保存（外部送信なし）</span>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  inline-size: 16.5rem;
  flex: none;
  block-size: 100dvh;
  border-inline-end: 1px solid var(--line);
  background: var(--paper);
  overflow-y: auto;
  transition: inline-size .15s ease;
}
.sidebar.collapsed {
  inline-size: 3.4rem;
}
@media (max-width: 48rem) {
  .sidebar:not(.collapsed) {
    position: fixed;
    inset: 0 auto 0 0;
    z-index: 40;
    box-shadow: 4px 0 24px rgba(0, 0, 0, 0.16);
  }
}
.sidebar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .4rem;
  padding: .65rem .75rem;
  border-bottom: 1px solid var(--line);
}
.sidebar.collapsed .sidebar-top {
  justify-content: center;
  padding-inline: .35rem;
}
.sidebar-brand-wrap {
  display: flex;
  align-items: center;
  gap: .45rem;
  min-width: 0;
}
.sidebar-brand-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 1.75rem;
  block-size: 1.75rem;
  border-radius: var(--radius-pill);
  background: var(--accent);
  color: var(--on-accent);
  flex: none;
}
.sidebar-brand-icon svg {
  inline-size: 1rem;
  block-size: 1rem;
}
.sidebar-brand {
  font-weight: 800;
  color: var(--ink);
  font-size: var(--text-md);
  letter-spacing: -0.015em;
  white-space: nowrap;
}
.year-select {
  padding: .18rem .6rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
  background: var(--paper);
  color: var(--ink);
  font-size: var(--text-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.sidebar-toggle {
  min-inline-size: 1.9rem;
  min-block-size: 1.9rem;
  padding: 0 .35rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
  background: var(--paper);
  color: var(--ink);
  cursor: pointer;
  flex: none;
}
.sidebar-toggle:hover {
  border-color: var(--ink-soft);
  background: var(--surface-subtle);
}
.sidebar-nav {
  padding: .6rem .5rem;
  display: grid;
  gap: .75rem;
}
.nav-section {
  display: grid;
  gap: .3rem;
}
.nav-section-title {
  margin: 0;
  padding-inline: .45rem;
  font-size: var(--text-2xs);
  font-weight: 700;
  color: var(--muted);
  letter-spacing: .03em;
}
.section-block {
  padding-top: .65rem;
  border-top: 1px solid var(--line);
}
.nav-list {
  display: grid;
  gap: .22rem;
  list-style: none;
  margin: 0;
  padding: 0;
}
.nav-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .4rem;
  padding: .42rem .65rem;
  border: 2px solid transparent;
  border-radius: var(--radius-pill);
  text-decoration: none;
  color: var(--ink);
  font-weight: 600;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.sidebar.collapsed .nav-link {
  justify-content: center;
  padding: .42rem .25rem;
}
.step-main {
  display: inline-flex;
  align-items: center;
  gap: .48rem;
  min-width: 0;
}
.step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 1.35rem;
  block-size: 1.35rem;
  border-radius: var(--radius-pill);
  background: var(--surface-subtle);
  border: 0;
  color: var(--ink-soft);
  font-size: var(--text-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  flex: none;
}
.nav-link.active .step-num {
  background: var(--accent);
  color: var(--on-accent);
}
.nav-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.nav-link:not(.disabled):not(.active):hover {
  background: var(--surface-subtle);
}
.nav-link.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--ink);
  font-weight: 700;
}
.nav-link.disabled {
  color: var(--muted);
  opacity: .55;
  cursor: not-allowed;
}
.nav-pill {
  flex: none;
}
.sidebar-footer {
  margin-top: auto;
  display: flex;
  align-items: center;
  gap: .45rem;
  padding: .65rem .9rem;
  border-top: 1px solid var(--line);
  font-size: var(--text-2xs);
  font-weight: 600;
  color: var(--muted);
}
.sidebar-footer-dot {
  inline-size: .48rem;
  block-size: .48rem;
  border-radius: 50%;
  background: var(--accent);
  flex: none;
}
</style>
