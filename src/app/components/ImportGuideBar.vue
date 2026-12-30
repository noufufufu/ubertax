<script setup lang="ts">
import { computed, ref } from 'vue'
import ServiceFileGuide from './ServiceFileGuide.vue'
import {
  SERVICE_FILE_GUIDES,
  type ServiceFileGuideKind,
} from '../workflow/serviceFileGuides.ts'

const props = defineProps<{
  kind: ServiceFileGuideKind
}>()

const dialogEl = ref<HTMLDialogElement | null>(null)
const guide = computed(() => SERVICE_FILE_GUIDES[props.kind])

function openModal(): void {
  dialogEl.value?.showModal()
}

function closeModal(): void {
  dialogEl.value?.close()
}

function onDialogClick(event: MouseEvent): void {
  if (event.target === dialogEl.value) {
    closeModal()
  }
}
</script>

<template>
  <div class="import-guide-bar">
    <span class="import-guide-text">
      ファイルがまだ手元にない場合は、公式サイトからの取得手順とファイル見本を確認できます。
    </span>
    <button type="button" class="mini-button guide-open-btn" @click="openModal">
      ？ 取得方法・見本を見る
    </button>
  </div>

  <dialog
    ref="dialogEl"
    class="guide-dialog"
    aria-labelledby="import-guide-dialog-title"
    @click="onDialogClick"
  >
    <div class="guide-dialog-inner">
      <header class="guide-dialog-head">
        <h3 id="import-guide-dialog-title">{{ guide.title }} の取得・取り込み方法</h3>
        <button type="button" class="mini-button" @click="closeModal">閉じる</button>
      </header>

      <div class="guide-dialog-body">
        <ServiceFileGuide :kind="kind" mode="modal" />
      </div>

      <footer class="guide-dialog-footer">
        <p class="guide-footer-note">
          ダウンロードできたらこの画面を閉じ、ドロップエリアへファイルをまとめてドロップしてください。
        </p>
        <button type="button" class="button" @click="closeModal">閉じて取り込みへ戻る</button>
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
  gap: .45rem .85rem;
  padding: .45rem .75rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}
.import-guide-text {
  font-size: var(--text-xs);
  color: var(--muted);
}
.guide-open-btn {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 40%, var(--line));
}

.guide-dialog {
  width: min(95vw, 54rem);
  max-height: 90dvh;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 22px 54px -16px rgba(15, 23, 42, .42);
}
.guide-dialog::backdrop {
  background: rgba(15, 23, 42, .45);
}
.guide-dialog-inner {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  max-height: 90dvh;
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
