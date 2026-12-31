<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import ServiceFileGuide from './ServiceFileGuide.vue'
import {
  SERVICE_FILE_GUIDES,
  type ServiceFileGuideKind,
} from '../workflow/serviceFileGuides.ts'

const props = withDefaults(defineProps<{
  kind: ServiceFileGuideKind
  layout?: 'bar' | 'card'
}>(), {
  layout: 'bar',
})

const titleId = useId()
const dialogEl = ref<HTMLDialogElement | null>(null)
const guide = computed(() => SERVICE_FILE_GUIDES[props.kind])
const isManualGuide = computed(() => props.kind === 'rocketnow-manual')

const openButtonLabel = computed(() =>
  isManualGuide.value ? '明細書の見本・取り込み方法' : '取得手順・見本を見る',
)

const footerText = computed(() =>
  isManualGuide.value
    ? '明細書を用意できたらこの画面を閉じ、一括取り込み（または手入力）から登録してください。'
    : 'ダウンロードできたらこの画面を閉じ、ドロップエリアへファイルをまとめてドロップしてください。',
)

function openModal(): void {
  const dialog = dialogEl.value
  if (!dialog || dialog.open) return
  dialog.showModal()
}

function closeModal(): void {
  dialogEl.value?.close()
}

let pressedOutside = false

function isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const r = dialog.getBoundingClientRect()
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
}

function onPointerDown(event: PointerEvent): void {
  const dialog = dialogEl.value
  if (!dialog) return
  pressedOutside = isOutsideDialog(event, dialog)
}

function onPointerUp(event: PointerEvent): void {
  const dialog = dialogEl.value
  if (!dialog) return
  if (pressedOutside && isOutsideDialog(event, dialog)) {
    dialog.close()
  }
  pressedOutside = false
}

onMounted(() => {
  const dialog = dialogEl.value
  if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
  dialog.addEventListener('pointerdown', onPointerDown)
  dialog.addEventListener('pointerup', onPointerUp)
})

onBeforeUnmount(() => {
  const dialog = dialogEl.value
  if (!dialog) return
  dialog.removeEventListener('pointerdown', onPointerDown)
  dialog.removeEventListener('pointerup', onPointerUp)
})
</script>

<template>
  <div class="import-guide-bar" :class="{ 'is-card': layout === 'card' }">
    <div class="import-guide-summary">
      <div class="import-guide-title-row">
        <span class="guide-badge">{{ guide.badge }}</span>
        <strong class="guide-title">{{ guide.title }}</strong>
      </div>
      <p class="import-guide-text">{{ guide.shortSummary }}</p>
    </div>
    <button type="button" class="mini-button guide-open-btn" @click="openModal">
      {{ openButtonLabel }}
    </button>
  </div>

  <dialog
    ref="dialogEl"
    v-bind="({ closedby: 'any' } as Record<string, string>)"
    class="guide-dialog"
    :aria-labelledby="titleId"
  >
    <div class="guide-dialog-inner">
      <header class="guide-dialog-head">
        <h3 :id="titleId">{{ guide.title }} の取得・取り込み方法</h3>
        <button type="button" class="mini-button" @click="closeModal">閉じる</button>
      </header>

      <div class="guide-dialog-body">
        <ServiceFileGuide :kind="kind" mode="modal" />
      </div>

      <footer class="guide-dialog-footer">
        <p class="guide-footer-note">
          {{ footerText }}
        </p>
        <button type="button" class="button" autofocus @click="closeModal">閉じて取り込みへ戻る</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.import-guide-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .55rem 1rem;
  padding: .6rem .85rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}
.import-guide-summary {
  flex: 1 1 22rem;
  display: grid;
  gap: .25rem;
}
.import-guide-bar.is-card {
  flex-direction: column;
  align-items: stretch;
  justify-content: space-between;
  gap: .55rem;
  height: 100%;
}
.import-guide-bar.is-card .import-guide-summary {
  flex: 0 0 auto;
}
.import-guide-bar.is-card .guide-open-btn {
  align-self: flex-start;
}
.import-guide-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem .55rem;
}
.guide-badge {
  display: inline-flex;
  align-items: center;
  padding: .1rem .5rem;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-dark);
  font-size: var(--text-2xs);
  font-weight: 700;
}
.guide-title {
  font-size: var(--text-sm);
  color: var(--ink);
}
.import-guide-text {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  line-height: 1.5;
}
.guide-open-btn {
  flex: none;
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
}

.guide-dialog {
  width: min(95vw, 58rem);
  max-height: 92dvh;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 22px 54px -16px rgba(15, 23, 42, .42);
}
.guide-dialog:modal {
  overscroll-behavior: contain;
}
.guide-dialog::backdrop {
  background: rgba(15, 23, 42, .45);
  overflow: hidden;
  overscroll-behavior: contain;
}
.guide-dialog-inner {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  max-height: 92dvh;
}
.guide-dialog-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: .75rem;
  padding: .9rem 1.15rem;
  border-bottom: 1px solid var(--line);
}
.guide-dialog-head h3 {
  margin: 0;
  font-size: var(--text-lg);
  color: var(--accent-dark);
}
.guide-dialog-body {
  overflow-y: auto;
  padding: 1rem 1.15rem;
}
.guide-dialog-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .5rem 1rem;
  padding: .8rem 1.15rem;
  border-top: 1px solid var(--line);
  background: var(--surface-subtle);
}
.guide-footer-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
}
</style>
