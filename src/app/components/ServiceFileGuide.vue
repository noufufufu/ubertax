<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import sampleDmcPdfImg from '../../assets/sample-dmc-pdf.png'
import sampleRocketNowImg from '../../assets/sample-rocketnow.png'
import sampleUberPdfImg from '../../assets/sample-uber-pdf.png'
import {
  BOOKMARKLET_GUIDE_URL,
  SERVICE_FILE_GUIDES,
  type ServiceFileGuideKind,
} from '../workflow/serviceFileGuides.ts'

export type { ServiceFileGuideKind }

const props = withDefaults(defineProps<{
  kind: ServiceFileGuideKind
  mode?: 'inline' | 'modal'
}>(), {
  mode: 'inline',
})

const guide = computed(() => SERVICE_FILE_GUIDES[props.kind])
const sampleImageSrc = computed(() => {
  if (props.kind === 'uber-pdf') return sampleUberPdfImg
  if (props.kind === 'rocketnow-manual') return sampleRocketNowImg
  return sampleDmcPdfImg
})
const previewDialog = ref<HTMLDialogElement | null>(null)
const zoomTitleId = useId()

function openZoom(): void {
  const dialog = previewDialog.value
  if (!dialog || dialog.open) return
  dialog.showModal()
}

function closeZoom(): void {
  previewDialog.value?.close()
}

let pressedOutside = false

function isOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const r = dialog.getBoundingClientRect()
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
}

function onPointerDown(event: PointerEvent): void {
  const dialog = previewDialog.value
  if (!dialog) return
  pressedOutside = isOutsideDialog(event, dialog)
}

function onPointerUp(event: PointerEvent): void {
  const dialog = previewDialog.value
  if (!dialog) return
  if (pressedOutside && isOutsideDialog(event, dialog)) {
    dialog.close()
  }
  pressedOutside = false
}

onMounted(() => {
  const dialog = previewDialog.value
  if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return
  dialog.addEventListener('pointerdown', onPointerDown)
  dialog.addEventListener('pointerup', onPointerUp)
})

onBeforeUnmount(() => {
  const dialog = previewDialog.value
  if (!dialog) return
  dialog.removeEventListener('pointerdown', onPointerDown)
  dialog.removeEventListener('pointerup', onPointerUp)
})
</script>

<template>
  <div class="guide-root" :class="{ 'is-modal': mode === 'modal' }">
    <div class="guide-shell">
      <!-- 左：ファイル概要（inline 時は簡潔な取得手順も表示） -->
      <div class="guide-info">
        <div class="guide-head">
          <span class="guide-badge">{{ guide.badge }}</span>
          <code class="guide-file-example">{{ guide.fileExample }}</code>
        </div>
        <p class="guide-summary">{{ guide.summary }}</p>
        <p v-if="guide.subNote" class="guide-subnote">{{ guide.subNote }}</p>

        <div class="guide-steps-box">
          <div class="guide-steps-head">
            <h4 class="guide-subheading">
              {{ kind === 'rocketnow-manual' ? '取り込みの流れ' : 'ダウンロード手順' }}
            </h4>
            <div v-if="guide.officialDomains?.length" class="domain-list" aria-label="正規ドメイン">
              <code v-for="domain in guide.officialDomains" :key="domain" class="domain-chip">{{ domain }}</code>
            </div>
          </div>
          <ol class="guide-steps">
            <li v-for="(step, idx) in guide.steps" :key="idx">{{ step }}</li>
          </ol>
          <p v-if="guide.noDirectLinkNote" class="no-link-note">※ {{ guide.noDirectLinkNote }}</p>
        </div>

        <section v-if="guide.bookmarkletNote" class="bookmarklet-box" aria-label="自動化ブックマークレット案内">
          <div class="bookmarklet-body">
            <h4>手作業で 1 年分をダウンロードするのが大変な場合（任意・PC 向け）</h4>
            <p>{{ guide.bookmarkletNote }}</p>
            <p class="bookmarklet-disclaimer">
              ※ 安全性・利用規約上の注意点および免責事項をご確認のうえ、ご自身の責任でご利用ください。
            </p>
          </div>
          <div class="bookmarklet-action">
            <a
              v-if="BOOKMARKLET_GUIDE_URL"
              class="mini-button portal-link"
              :href="BOOKMARKLET_GUIDE_URL"
              target="_blank"
              rel="noopener noreferrer"
            >
              自動化ブックマークレット ガイドを開く ↗
            </a>
            <button
              v-else
              type="button"
              class="mini-button"
              disabled
              title="ガイドページの公開 URL を設定すると開けるようになります"
            >
              自動化ブックマークレット ガイド（準備中）
            </button>
          </div>
        </section>

        <section v-else-if="guide.automationHint" class="bookmarklet-box" aria-label="ダウンロード補助のヒント">
          <div class="bookmarklet-body">
            <h4>手作業で 1 年分（24 回）ダウンロードするのが大変な場合</h4>
            <p>{{ guide.automationHint }}</p>
          </div>
        </section>
      </div>

      <!-- 右：ファイル見本プレビュー -->
      <div class="guide-preview-col">
        <div class="preview-header">
          <span class="preview-caption">ファイルの見本イメージ</span>
          <button
            v-if="mode === 'inline'"
            type="button"
            class="text-button zoom-trigger"
            @click="openZoom"
          >
            大きく見る ⤢
          </button>
        </div>

        <component
          :is="mode === 'inline' ? 'button' : 'div'"
          :type="mode === 'inline' ? 'button' : undefined"
          class="sample-frame"
          :class="{ 'is-static': mode === 'modal' }"
          :aria-label="mode === 'inline' ? `${guide.title}の見本を拡大表示` : undefined"
          @click="mode === 'inline' ? openZoom() : undefined"
        >
          <img
            :src="sampleImageSrc"
            :alt="`${guide.title}の見本画像`"
            class="sample-doc-img"
            loading="lazy"
          >
        </component>
        <p class="sample-dummy-note">
          ※ 氏名・連絡先・金額等はすべてダミー値に書き換えた見本画像です。
        </p>
      </div>
    </div>
  </div>

  <!-- 拡大プレビューモーダル（inline 時のみ） -->
  <dialog
    v-if="mode === 'inline'"
    ref="previewDialog"
    v-bind="({ closedby: 'any' } as Record<string, string>)"
    class="zoom-dialog"
    :aria-labelledby="zoomTitleId"
  >
    <div class="zoom-dialog-inner">
      <header class="zoom-dialog-head">
        <div>
          <h3 :id="zoomTitleId">{{ guide.title }}（見本）</h3>
          <code class="guide-file-example">{{ guide.fileExample }}</code>
        </div>
        <button type="button" class="mini-button" @click="closeZoom">閉じる</button>
      </header>

      <div class="zoom-dialog-body">
        <div class="zoom-image-frame">
          <img
            :src="sampleImageSrc"
            :alt="`${guide.title}の見本画像（原寸）`"
            class="sample-doc-img"
          >
        </div>

        <p class="zoom-caution">※ 氏名・連絡先・金額等はすべてダミー値に書き換えた見本画像です。</p>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.guide-root {
  display: grid;
  gap: 1rem;
}
.guide-shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 1rem 1.25rem;
  align-items: start;
}
.guide-root.is-modal .guide-shell {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
}
.sample-dummy-note {
  margin: 0;
  font-size: var(--text-2xs);
  color: var(--muted);
}
.guide-info {
  display: grid;
  gap: .55rem;
}
.guide-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem .6rem;
}
.guide-badge {
  display: inline-flex;
  align-items: center;
  padding: .12rem .55rem;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-dark);
  font-size: var(--text-2xs);
  font-weight: 700;
}
.guide-file-example {
  font-size: var(--text-2xs);
  color: var(--muted);
  background: var(--surface-subtle);
  padding: .1rem .4rem;
  border-radius: .25rem;
}
.guide-summary {
  margin: 0;
  font-size: var(--text-base);
  color: var(--ink);
  line-height: 1.55;
}
.guide-subnote {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  line-height: 1.5;
}
.guide-steps-box {
  display: grid;
  gap: .4rem;
  padding: .65rem .75rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
}
.guide-steps-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .35rem .6rem;
}
.guide-subheading {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--accent-dark);
}
.guide-steps {
  margin: 0;
  padding-inline-start: 1.25rem;
  display: grid;
  gap: .35rem;
  font-size: var(--text-xs);
  color: var(--ink);
  line-height: 1.55;
}
.portal-link {
  text-decoration: none;
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}
.domain-list {
  display: flex;
  flex-wrap: wrap;
  gap: .3rem;
}
.domain-chip {
  font-size: var(--text-2xs);
  color: var(--accent-dark);
  background: var(--paper);
  border: 1px solid var(--line);
  padding: .1rem .45rem;
  border-radius: .25rem;
}
.no-link-note {
  margin: .15rem 0 0;
  font-size: var(--text-2xs);
  color: var(--muted);
  line-height: 1.5;
}
.bookmarklet-box {
  display: grid;
  gap: .55rem;
  padding: .75rem .85rem;
  border: 1px dashed var(--folder-border);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
}
.bookmarklet-body {
  flex: 1 1 20rem;
  display: grid;
  gap: .25rem;
}
.bookmarklet-body h4 {
  margin: 0;
  font-size: var(--text-base);
  color: var(--ink);
}
.bookmarklet-body p {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  line-height: 1.5;
}
.bookmarklet-disclaimer {
  font-size: var(--text-2xs);
}
.bookmarklet-action {
  flex: none;
}

/* 右カラム：サンプルプレビュー */
.guide-preview-col {
  display: grid;
  gap: .35rem;
}
.preview-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: .5rem;
}
.preview-caption {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--muted);
}
.zoom-trigger {
  min-height: auto;
  font-size: var(--text-xs);
}
.sample-frame {
  display: block;
  width: 100%;
  padding: 0;
  border: 1px solid var(--folder-border);
  border-radius: var(--radius-control);
  background: var(--paper);
  text-align: start;
  cursor: zoom-in;
  overflow: hidden;
  box-shadow: 0 4px 14px -10px rgba(24, 48, 74, .28);
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.sample-frame.is-static {
  cursor: default;
}
.sample-frame:not(.is-static):hover {
  border-color: var(--accent);
  box-shadow: 0 6px 18px -10px rgba(5, 148, 79, .22);
}

.sample-doc-img {
  display: block;
  width: 100%;
  height: auto;
  background: #ffffff;
}

/* 拡大モーダル */
.zoom-dialog {
  width: min(95vw, 56rem);
  max-height: 92dvh;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 20px 48px -16px rgba(15, 23, 42, .4);
}
.zoom-dialog:modal {
  overscroll-behavior: contain;
}
.zoom-dialog::backdrop {
  background: rgba(15, 23, 42, .45);
  overflow: hidden;
  overscroll-behavior: contain;
}
.zoom-dialog-inner {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: .85rem;
  max-height: 92dvh;
  padding: 1rem 1.15rem 1.15rem;
}
.zoom-dialog-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: .75rem;
}
.zoom-dialog-head h3 {
  margin: 0 0 .2rem;
  font-size: var(--text-lg);
}
.zoom-dialog-body {
  display: grid;
  gap: .65rem;
  overflow-y: auto;
}
.zoom-image-frame {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  overflow: hidden;
  background: #ffffff;
}
.zoom-caution {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
}

@media (max-width: 48rem) {
  .guide-shell,
  .guide-root.is-modal .guide-shell {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
