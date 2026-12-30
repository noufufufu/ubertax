<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { CalendarMonth } from '../../util/periods.ts'
import DmcStatementsPanel from '../components/DmcStatementsPanel.vue'
import RocketNowStatementsPanel from '../components/RocketNowStatementsPanel.vue'
import ServiceSelectionPanel from '../components/ServiceSelectionPanel.vue'
import UberStatementsPanel from '../components/UberStatementsPanel.vue'
import { useYearContext } from '../composables/useYearContext.ts'
import { defaultServiceId, services, type ServiceId } from '../services.ts'

const props = withDefaults(defineProps<{
  year: number
  initialService?: ServiceId
  month?: CalendarMonth | null
  openImport?: boolean
  openServices?: boolean
}>(), {
  initialService: undefined,
  month: null,
  openImport: false,
  openServices: false,
})

const route = useRoute()
const router = useRouter()
const { store, enabledServiceIds, visibleServices, suiteSummary } = useYearContext(() => props.year)

const serviceSelectorOpen = ref(props.openServices || enabledServiceIds.value.length === 0)

watch(
  () => props.year,
  () => {
    serviceSelectorOpen.value = props.openServices || enabledServiceIds.value.length === 0
  },
)

const activeService = ref<ServiceId>(
  props.initialService && enabledServiceIds.value.includes(props.initialService)
    ? props.initialService
    : (enabledServiceIds.value[0] ?? defaultServiceId),
)

watch(
  () => [props.initialService, enabledServiceIds.value] as const,
  ([nextInitial, enabled]) => {
    if (nextInitial && enabled.includes(nextInitial)) {
      activeService.value = nextInitial
      return
    }
    if (!enabled.includes(activeService.value) && enabled.length > 0) {
      activeService.value = enabled[0]
    }
  },
)

function selectServiceTab(id: ServiceId): void {
  activeService.value = id
  const query: Record<string, unknown> = { ...route.query, service: id }
  delete query.services
  void router.replace({ name: 'import', params: { year: props.year }, query: query as typeof route.query })
}

function toggleService(id: ServiceId, checked: boolean): void {
  const current = new Set(enabledServiceIds.value)
  if (checked) current.add(id)
  else current.delete(id)
  const next = services.map(s => s.id).filter(sid => current.has(sid))
  store.updateEnabledServices(props.year, next)
  if (checked) {
    activeService.value = id
  }
}

function serviceBadge(id: ServiceId): { text: string; tone: 'ok' | 'pending' } {
  const summary = suiteSummary.value.services[id]
  if (!summary || summary.missingMonthsCount > 0) {
    return { text: '取込中', tone: 'pending' }
  }
  return { text: '完了', tone: 'ok' }
}
</script>

<template>
  <section class="detail-layout import-layout" aria-labelledby="section-heading">
    <!-- 上部：利用サービス選択＆切替バー -->
    <header class="detail-panel service-bar" :class="{ 'main-frame': visibleServices.length === 0 }">
      <div class="service-bar-top">
        <div v-if="visibleServices.length > 0" class="service-tabs" role="tablist" aria-label="取り込むサービスの切り替え">
          <button
            v-for="svc in visibleServices"
            :key="svc.id"
            type="button"
            role="tab"
            class="service-tab"
            :class="{ active: activeService === svc.id }"
            :aria-selected="activeService === svc.id"
            @click="selectServiceTab(svc.id)"
          >
            <span class="svc-dot" :class="`svc-${svc.id}`" aria-hidden="true" />
            <span>{{ svc.label }}</span>
            <span class="status-pill" :class="serviceBadge(svc.id).tone">
              {{ serviceBadge(svc.id).text }}
            </span>
          </button>
        </div>
        <div v-else class="no-service-heading">
          <h2 class="panel-title">利用する配達サービスを選んでください</h2>
          <p class="panel-note">選択すると、すぐに明細の取り込み画面が表示されます。</p>
        </div>

        <button
          v-if="visibleServices.length > 0"
          type="button"
          class="mini-button"
          :aria-expanded="serviceSelectorOpen"
          @click="serviceSelectorOpen = !serviceSelectorOpen"
        >
          {{ serviceSelectorOpen ? 'サービス選択を閉じる ▴' : '＋ 利用サービスの選択・変更' }}
        </button>
      </div>

      <div v-if="visibleServices.length === 0 || serviceSelectorOpen" class="service-selector-body">
        <ServiceSelectionPanel
          :selected-services="enabledServiceIds"
          @toggle-service="toggleService"
        />
      </div>
    </header>

    <!-- メイン領域：選択中サービスの明細取り込み・一覧 -->
    <div v-if="visibleServices.length > 0" class="import-panel-host">
      <UberStatementsPanel
        v-if="activeService === 'uber'"
        :year="year"
        :month="month"
        :open-import="openImport"
      />
      <DmcStatementsPanel
        v-else-if="activeService === 'demaekan'"
        :year="year"
        :month="month"
        :open-import="openImport"
      />
      <RocketNowStatementsPanel
        v-else-if="activeService === 'rocketnow'"
        :year="year"
        :month="month"
      />
    </div>

    <!-- 下部パイプラインフッター（ロックなし） -->
    <footer class="pipeline-footer">
      <span class="pipeline-hint">未取込の期間があっても次のステップへ進めます。</span>
      <RouterLink class="button" :to="{ name: 'settings', params: { year } }">
        次へ：2. 記帳ルールを確認 →
      </RouterLink>
    </footer>
  </section>
</template>

<style scoped>
.import-layout {
  display: grid;
  align-content: start;
  gap: .9rem;
}
.service-bar {
  display: grid;
  gap: .85rem;
}
.service-bar-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .6rem 1rem;
}
.service-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: .25rem;
  padding: .22rem;
  border-radius: var(--radius-pill);
  background: var(--surface-subtle);
}
.service-tab {
  display: inline-flex;
  align-items: center;
  gap: .42rem;
  min-height: 2rem;
  padding: .26rem .85rem;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--muted);
  font-weight: 700;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
.service-tab:hover:not(.active) {
  color: var(--ink);
}
.service-tab.active {
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}
.service-selector-body {
  padding-top: .5rem;
  border-top: 1px solid var(--line);
}
.import-panel-host :deep(.table-view) {
  border: 2px solid var(--accent);
  border-radius: var(--radius-panel);
  background: var(--paper);
  box-shadow: var(--main-frame-shadow);
  overflow: hidden;
}
.import-panel-host :deep(.table-panel) {
  border: 0;
  border-radius: 0;
}
.import-panel-host :deep(.detail-layout) {
  gap: 0;
}
.import-panel-host :deep(.detail-layout > *) {
  max-width: none;
}
.pipeline-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .65rem 1rem;
  padding-top: .35rem;
}
.pipeline-hint {
  color: var(--muted);
  font-size: var(--text-xs);
}
</style>
