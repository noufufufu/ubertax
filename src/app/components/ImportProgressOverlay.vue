<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

const props = withDefaults(defineProps<{
  open: boolean
  busy: boolean
  title: string
  resultTitle?: string
  current: number
  total: number
  currentFileName?: string
  cancellable?: boolean
}>(), {
  resultTitle: '解析結果の確認',
  currentFileName: '',
  cancellable: true,
})

const emit = defineEmits<{
  cancel: []
}>()

const percent = computed(() => {
  if (props.total <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((props.current / props.total) * 100)))
})

function handleBeforeUnload(event: BeforeUnloadEvent): void {
  if (!props.open) return
  event.preventDefault()
  event.returnValue = ''
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      window.addEventListener('beforeunload', handleBeforeUnload)
    } else {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
})

onBeforeRouteLeave(() => {
  if (props.open) {
    return false
  }
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="import-overlay-backdrop"
      role="dialog"
      aria-modal="true"
      :aria-busy="busy"
      :aria-label="busy ? title : resultTitle"
    >
      <div class="import-overlay-card" :class="{ wide: !busy }">
        <template v-if="busy">
          <div class="overlay-head">
            <span class="spinner" aria-hidden="true" />
            <h2 class="overlay-title">{{ title }}</h2>
          </div>

          <p class="overlay-note">
            処理が完了するまで画面を切り替えずにお待ちください。
          </p>

          <div class="progress-wrap">
            <div class="progress-meta">
              <strong>{{ current }} / {{ total }} ファイル</strong>
              <span class="progress-pct">{{ percent }}%</span>
            </div>
            <div
              class="progress-track"
              role="progressbar"
              :aria-valuenow="current"
              aria-valuemin="0"
              :aria-valuemax="total"
            >
              <div class="progress-fill" :style="{ width: `${percent}%` }" />
            </div>
            <p v-if="currentFileName" class="current-file" :title="currentFileName">
              処理中: {{ currentFileName }}
            </p>
          </div>

          <div v-if="cancellable" class="overlay-actions">
            <button type="button" class="mini-button danger" @click="emit('cancel')">
              解析を中断する
            </button>
          </div>
        </template>

        <template v-else>
          <div class="overlay-head">
            <h2 class="overlay-title">{{ resultTitle }}</h2>
          </div>

          <div class="overlay-body">
            <slot />
          </div>

          <div class="overlay-actions">
            <slot name="actions" />
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.import-overlay-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(2px);
}
.import-overlay-card {
  width: min(28rem, 100%);
  max-height: min(85dvh, 46rem);
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: .85rem;
  padding: 1.25rem 1.4rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  box-shadow: 0 18px 48px rgba(15, 23, 42, 0.24);
}
.import-overlay-card.wide {
  width: min(48rem, 100%);
}
.overlay-head {
  display: flex;
  align-items: center;
  gap: .65rem;
}
.spinner {
  width: 1.15rem;
  height: 1.15rem;
  border: 2.5px solid var(--line);
  border-top-color: var(--accent);
  border-radius: 50%;
  flex: none;
  animation: import-spin .8s linear infinite;
}
@keyframes import-spin {
  to { transform: rotate(360deg); }
}
.overlay-title {
  margin: 0;
  font-size: 1rem;
  color: var(--ink);
}
.overlay-note {
  margin: 0;
  color: var(--muted);
}
.overlay-body {
  min-height: 0;
  overflow: auto;
  display: grid;
  gap: .6rem;
}
.progress-wrap {
  display: grid;
  gap: .4rem;
}
.progress-meta {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: var(--text-md);
  font-variant-numeric: tabular-nums;
}
.progress-pct {
  color: var(--accent-dark);
  font-weight: 700;
}
.progress-track {
  height: .55rem;
  border-radius: 999px;
  background: var(--surface-subtle);
  overflow: hidden;
  border: 1px solid var(--line);
}
.progress-fill {
  height: 100%;
  background: var(--accent);
  transition: width .15s ease-out;
}
.current-file {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.overlay-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: .5rem;
  padding-top: .25rem;
  border-top: 1px solid var(--line);
}
</style>
