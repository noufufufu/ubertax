<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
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
  openServices?: boolean
}>(), {
  initialService: undefined,
  month: null,
  openServices: false,
})

const route = useRoute()
const router = useRouter()
const { store, enabledServiceIds, visibleServices, suiteSummary } = useYearContext(() => props.year)

const serviceDialogEl = ref<HTMLDialogElement | null>(null)
const serviceDialogTitleId = useId()
const draftInitialServices = ref<ServiceId[]>([])

watch(
  () => [props.year, visibleServices.value.length] as const,
  ([, count]) => {
    if (count === 0) {
      draftInitialServices.value = []
    }
  },
)

function toggleInitialDraftService(id: ServiceId, checked: boolean): void {
  const current = new Set(draftInitialServices.value)
  if (checked) current.add(id)
  else current.delete(id)
  draftInitialServices.value = services.map(s => s.id).filter(sid => current.has(sid))
}

function commitInitialServices(): void {
  const next = services.map(s => s.id).filter(sid => draftInitialServices.value.includes(sid))
  if (next.length === 0) return
  store.updateEnabledServices(props.year, next)
  activeService.value = next[0]
}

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

function openServiceDialog(): void {
  const dialog = serviceDialogEl.value
  if (!dialog || dialog.open) return
  dialog.showModal()
}

function closeServiceDialog(): void {
  serviceDialogEl.value?.close()
}

function onServiceDialogClose(): void {
  if ('services' in route.query) {
    const query = { ...route.query }
    delete query.services
    void router.replace({ name: 'import', params: { year: props.year }, query })
  }
}

watch(
  () => [props.openServices, props.year, visibleServices.value.length] as const,
  ([shouldOpen, , count]) => {
    if (shouldOpen && count > 0) {
      openServiceDialog()
    }
  },
)

let pressedOutside = false

function isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const r = dialog.getBoundingClientRect()
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
}

function onDialogPointerDown(event: PointerEvent): void {
  const dialog = serviceDialogEl.value
  if (!dialog) return
  pressedOutside = isOutsideDialog(event, dialog)
}

function onDialogPointerUp(event: PointerEvent): void {
  const dialog = serviceDialogEl.value
  if (!dialog) return
  if (pressedOutside && isOutsideDialog(event, dialog)) {
    dialog.close()
  }
  pressedOutside = false
}

onMounted(() => {
  if (props.openServices && visibleServices.value.length > 0) {
    openServiceDialog()
  }
  const dialog = serviceDialogEl.value
  if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
  dialog.addEventListener('pointerdown', onDialogPointerDown)
  dialog.addEventListener('pointerup', onDialogPointerUp)
})

onBeforeUnmount(() => {
  const dialog = serviceDialogEl.value
  if (!dialog) return
  dialog.removeEventListener('pointerdown', onDialogPointerDown)
  dialog.removeEventListener('pointerup', onDialogPointerUp)
})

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
    <!-- 初回・未選択時のみインラインでサービス選択を表示 -->
    <div v-if="visibleServices.length === 0" class="detail-panel main-frame empty-service-panel">
      <div class="no-service-heading">
        <h2 class="panel-title">利用する配達サービスを選んでください</h2>
        <p class="panel-note">利用しているサービスをすべて選び、「取り込みを始める」を押してください（あとからいつでも変更できます）。</p>
      </div>
      <ServiceSelectionPanel
        :selected-services="draftInitialServices"
        @toggle-service="toggleInitialDraftService"
      />
      <div class="empty-service-actions">
        <button
          type="button"
          class="button"
          :disabled="draftInitialServices.length === 0"
          @click="commitInitialServices"
        >
          {{ draftInitialServices.length > 0 ? `選択した ${draftInitialServices.length} サービスで取り込みを始める →` : 'サービスを1つ以上選択してください' }}
        </button>
      </div>
    </div>

    <!-- 通常時：メインフレーム直結のサービス切替タブ＋明細取り込み・一覧 -->
    <div v-else class="import-workspace main-frame">
      <header class="import-service-header">
        <div class="service-tabs" role="tablist" aria-label="取り込むサービスの切り替え">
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

        <button
          type="button"
          class="mini-button"
          @click="openServiceDialog"
        >
          利用サービスの変更
        </button>
      </header>

      <div class="import-panel-host">
        <UberStatementsPanel
          v-if="activeService === 'uber'"
          :year="year"
          :month="month"
        />
        <DmcStatementsPanel
          v-else-if="activeService === 'demaekan'"
          :year="year"
          :month="month"
        />
        <RocketNowStatementsPanel
          v-else-if="activeService === 'rocketnow'"
          :year="year"
          :month="month"
        />
      </div>
    </div>

    <!-- 利用サービス選択モーダル -->
    <dialog
      ref="serviceDialogEl"
      v-bind="({ closedby: 'any' } as Record<string, string>)"
      class="service-dialog"
      :aria-labelledby="serviceDialogTitleId"
      @close="onServiceDialogClose"
    >
      <div class="service-dialog-inner">
        <header class="service-dialog-head">
          <h2 :id="serviceDialogTitleId">利用する配達サービスの選択・変更</h2>
          <button type="button" class="mini-button" @click="closeServiceDialog">閉じる</button>
        </header>

        <div class="service-dialog-body">
          <p class="service-dialog-note">
            この年度で利用している配達サービスを選んでください。チェックを外しても取り込み済みの明細データは削除されません。
          </p>
          <ServiceSelectionPanel
            :selected-services="enabledServiceIds"
            @toggle-service="toggleService"
          />
        </div>

        <footer class="service-dialog-footer">
          <button type="button" class="button" autofocus @click="closeServiceDialog">完了</button>
        </footer>
      </div>
    </dialog>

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
.empty-service-panel {
  display: grid;
  gap: .9rem;
}
.empty-service-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: .25rem;
}
.import-workspace {
  overflow: hidden;
}
.import-service-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .55rem 1rem;
  padding: .65rem .9rem;
  border-bottom: 1px solid var(--line);
  background: var(--surface-tint);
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
.import-panel-host :deep(.table-view),
.import-panel-host :deep(.table-panel) {
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

.service-dialog {
  width: min(94vw, 42rem);
  max-height: 88dvh;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 22px 54px -16px rgba(15, 23, 42, .42);
}
.service-dialog:modal {
  overscroll-behavior: contain;
}
.service-dialog::backdrop {
  background: rgba(15, 23, 42, .45);
  overflow: hidden;
  overscroll-behavior: contain;
}
.service-dialog-inner {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  max-height: 88dvh;
}
.service-dialog-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: .75rem;
  padding: .9rem 1.15rem;
  border-bottom: 1px solid var(--line);
}
.service-dialog-head h2 {
  margin: 0;
  font-size: var(--text-lg);
  color: var(--ink);
}
.service-dialog-body {
  display: grid;
  gap: .75rem;
  overflow-y: auto;
  padding: 1rem 1.15rem;
}
.service-dialog-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  line-height: 1.5;
}
.service-dialog-footer {
  display: flex;
  justify-content: flex-end;
  padding: .75rem 1.15rem;
  border-top: 1px solid var(--line);
  background: var(--surface-subtle);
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
