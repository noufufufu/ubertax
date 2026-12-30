<script setup lang="ts">
import { computed, ref } from 'vue'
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
const previewDialog = ref<HTMLDialogElement | null>(null)

function openZoom(): void {
  previewDialog.value?.showModal()
}

function closeZoom(): void {
  previewDialog.value?.close()
}

function onDialogClick(event: MouseEvent): void {
  if (event.target === previewDialog.value) {
    closeZoom()
  }
}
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

        <div v-if="mode === 'inline'" class="guide-steps-box">
          <h4 class="guide-subheading">どこからダウンロードするか</h4>
          <ol class="guide-steps">
            <li v-for="(step, idx) in guide.steps" :key="idx">{{ step }}</li>
          </ol>
          <p v-if="guide.noDirectLinkNote" class="no-link-note">※ {{ guide.noDirectLinkNote }}</p>
        </div>

        <p v-if="mode === 'inline'" class="guide-caution">※ {{ guide.caution }}</p>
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
          <!-- Uber PDF 見本 -->
          <div v-if="kind === 'uber-pdf'" class="mock-doc mock-uber-pdf">
            <div class="mock-top">
              <div>
                <span class="mock-logo">Uber</span>
                <span class="mock-doc-type">売上明細（週次）</span>
              </div>
              <span class="mock-period-pill">2025/01/06 04:00 〜 01/13 04:00</span>
            </div>
            <div class="mock-kpi-row">
              <div class="mock-kpi highlight">
                <span class="mock-kpi-label">合計売上（報酬）</span>
                <strong class="mock-kpi-val">¥42,850</strong>
              </div>
              <div class="mock-kpi">
                <span class="mock-kpi-label">現金受取（相殺）</span>
                <strong class="mock-kpi-val">-¥6,200</strong>
              </div>
              <div class="mock-kpi highlight-soft">
                <span class="mock-kpi-label">銀行振込額</span>
                <strong class="mock-kpi-val">¥36,650</strong>
              </div>
            </div>
            <table class="mock-mini-table" aria-hidden="true">
              <thead>
                <tr>
                  <th>項目</th>
                  <th class="num">金額</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>配達報酬・クエスト</td><td class="num">¥42,850</td></tr>
                <tr><td>現金受取（お客様から預り）</td><td class="num">-¥6,200</td></tr>
                <tr class="mock-total"><td>お振込合計</td><td class="num">¥36,650</td></tr>
              </tbody>
            </table>
            <span class="mock-tag">読み取り対象：期間・売上・現金・銀行振込</span>
          </div>

          <!-- RocketNow 支払明細書見本 -->
          <div v-else-if="kind === 'rocketnow-manual'" class="mock-doc mock-dmc-pdf">
            <div class="mock-top">
              <div>
                <span class="mock-logo">RocketNow</span>
                <span class="mock-doc-type">支払明細書</span>
              </div>
              <span class="mock-period-pill">CP One Japan 合同会社</span>
            </div>
            <table class="mock-mini-table" aria-hidden="true">
              <thead>
                <tr>
                  <th>精算期間</th>
                  <th>詳細</th>
                  <th>支払日</th>
                  <th class="num">件数</th>
                  <th class="num">総支払額</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>20251112~20251118</td><td>配達</td><td>20251121</td><td class="num">8</td><td class="num">12,237円</td></tr>
                <tr><td>20251119~20251125</td><td>配達</td><td>20251128</td><td class="num">2</td><td class="num">1,300円</td></tr>
                <tr><td>20251126~20251202</td><td>配達</td><td>20251205</td><td class="num">3</td><td class="num">2,738円</td></tr>
              </tbody>
            </table>
            <p class="mock-foot-note">*10%の消費税込</p>
          </div>

          <!-- 出前館 支払通知書 PDF 見本 -->
          <div v-else class="mock-doc mock-dmc-pdf">
            <div class="mock-top">
              <div>
                <span class="mock-logo dmc">出前館</span>
                <span class="mock-doc-type">支払通知書</span>
              </div>
              <span class="mock-period-pill">2025年01月前半 (1/1〜1/15)</span>
            </div>
            <table class="mock-mini-table" aria-hidden="true">
              <thead>
                <tr>
                  <th>品名</th>
                  <th class="num">数量</th>
                  <th class="num">金額</th>
                </tr>
              </thead>
              <tbody>
                <tr class="mock-row-hi"><td>通常報酬額（基本＋ブースト）</td><td class="num">48</td><td class="num">¥34,200</td></tr>
                <tr><td>報酬のうち現金代引で相殺した金額</td><td class="num">—</td><td class="num">-¥5,400</td></tr>
                <tr><td>振込手数料</td><td class="num">1</td><td class="num">-¥220</td></tr>
                <tr class="mock-total"><td>お振込合計金額</td><td class="num">—</td><td class="num">¥28,580</td></tr>
              </tbody>
            </table>
            <div class="mock-sub-note">2ページ目以降の「代引配達預り金」明細も自動で集計されます</div>
            <span class="mock-tag">読み取り対象：期間・報酬・代引相殺・手数料・振込額</span>
          </div>
        </component>
      </div>
    </div>

    <!-- モーダル表示時：ダウンロード手順＋重要注意＋ブックマークレット案内を下段にゆったり展開 -->
    <template v-if="mode === 'modal'">
      <section class="modal-section" aria-label="ダウンロード手順">
        <div class="modal-section-head">
          <h4>ダウンロード手順</h4>
          <div v-if="guide.officialDomains?.length" class="domain-list" aria-label="正規ドメイン">
            <code v-for="domain in guide.officialDomains" :key="domain" class="domain-chip">{{ domain }}</code>
          </div>
        </div>
        <p v-if="guide.noDirectLinkNote" class="no-link-note">※ {{ guide.noDirectLinkNote }}</p>
        <ol class="guide-steps modal-steps">
          <li v-for="(step, idx) in guide.steps" :key="idx">{{ step }}</li>
        </ol>
      </section>

      <div class="callout warning modal-callout">
        <strong>⚠ {{ guide.cautionTitle }}</strong>
        <p>{{ guide.caution }}</p>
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
    </template>
  </div>

  <!-- 拡大プレビューモーダル（inline 時のみ） -->
  <dialog
    v-if="mode === 'inline'"
    ref="previewDialog"
    class="zoom-dialog"
    aria-labelledby="zoom-dialog-title"
    @click="onDialogClick"
  >
    <div class="zoom-dialog-inner">
      <header class="zoom-dialog-head">
        <div>
          <h3 id="zoom-dialog-title">{{ guide.title }}（見本）</h3>
          <code class="guide-file-example">{{ guide.fileExample }}</code>
        </div>
        <button type="button" class="mini-button" @click="closeZoom">閉じる</button>
      </header>

      <div class="zoom-dialog-body">
        <div v-if="kind === 'uber-pdf'" class="mock-doc mock-uber-pdf mock-large">
          <div class="mock-top">
            <div>
              <span class="mock-logo">Uber</span>
              <span class="mock-doc-type">売上明細（週次）</span>
            </div>
            <span class="mock-period-pill">2025/01/06 04:00 〜 2025/01/13 04:00</span>
          </div>
          <div class="mock-kpi-row">
            <div class="mock-kpi highlight">
              <span class="mock-kpi-label">合計売上（報酬）</span>
              <strong class="mock-kpi-val">¥42,850</strong>
            </div>
            <div class="mock-kpi">
              <span class="mock-kpi-label">現金受取（相殺）</span>
              <strong class="mock-kpi-val">-¥6,200</strong>
            </div>
            <div class="mock-kpi highlight-soft">
              <span class="mock-kpi-label">銀行振込額</span>
              <strong class="mock-kpi-val">¥36,650</strong>
            </div>
          </div>
          <table class="mock-mini-table">
            <thead>
              <tr><th>項目</th><th class="num">金額</th></tr>
            </thead>
            <tbody>
              <tr><td>配達報酬・プロモーション・クエスト</td><td class="num">¥42,850</td></tr>
              <tr><td>現金受取（お客様から預り）</td><td class="num">-¥6,200</td></tr>
              <tr class="mock-total"><td>お振込合計</td><td class="num">¥36,650</td></tr>
            </tbody>
          </table>
        </div>

        <div v-else-if="kind === 'rocketnow-manual'" class="mock-doc mock-dmc-pdf mock-large">
          <div class="mock-top">
            <div>
              <span class="mock-logo">RocketNow</span>
              <span class="mock-doc-type">支払明細書</span>
            </div>
            <span class="mock-period-pill">CP One Japan 合同会社</span>
          </div>
          <table class="mock-mini-table" aria-hidden="true">
            <thead>
              <tr>
                <th>精算期間</th>
                <th>詳細</th>
                <th>支払日</th>
                <th class="num">配達件数</th>
                <th class="num">総支払額</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>20251112~20251118</td><td>配達</td><td>20251121</td><td class="num">8</td><td class="num">12,237円</td></tr>
              <tr><td>20251119~20251125</td><td>配達</td><td>20251128</td><td class="num">2</td><td class="num">1,300円</td></tr>
              <tr><td>20251126~20251202</td><td>配達</td><td>20251205</td><td class="num">3</td><td class="num">2,738円</td></tr>
              <tr><td>20251203~20251209</td><td>配達</td><td>20251212</td><td class="num">10</td><td class="num">9,068円</td></tr>
            </tbody>
          </table>
          <p class="mock-foot-note">*10%の消費税込</p>
        </div>

        <div v-else class="mock-doc mock-dmc-pdf mock-large">
          <div class="mock-top">
            <div>
              <span class="mock-logo dmc">出前館</span>
              <span class="mock-doc-type">支払通知書</span>
            </div>
            <span class="mock-period-pill">2025年01月前半（2025/01/01 〜 2025/01/15）</span>
          </div>
          <table class="mock-mini-table">
            <thead>
              <tr><th>品名</th><th class="num">数量</th><th class="num">金額</th></tr>
            </thead>
            <tbody>
              <tr class="mock-row-hi"><td>通常報酬額（基本報酬＋ブースト報酬）</td><td class="num">48</td><td class="num">¥34,200</td></tr>
              <tr><td>報酬のうち現金代引で相殺した金額</td><td class="num">—</td><td class="num">-¥5,400</td></tr>
              <tr><td>振込手数料</td><td class="num">1</td><td class="num">-¥220</td></tr>
              <tr class="mock-total"><td>お振込合計金額</td><td class="num">—</td><td class="num">¥28,580</td></tr>
            </tbody>
          </table>
          <div class="mock-sub-note">2ページ目以降の「代引配達預り金」一覧も自動で読み取り、相殺差額を正確に記帳します。</div>
        </div>

        <p class="zoom-caution">※ 上記はダミー数値によるファイル構成の見本です。{{ guide.caution }}</p>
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
  gap: .3rem;
  font-size: var(--text-xs);
  color: var(--ink);
  line-height: 1.55;
}
.modal-steps {
  font-size: var(--text-base);
  gap: .38rem;
}
.guide-link-row {
  margin-top: .25rem;
}
.portal-link {
  text-decoration: none;
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}
.guide-caution {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--warning-text);
  line-height: 1.5;
}

/* モーダル専用セクション */
.modal-section {
  display: grid;
  gap: .45rem;
  padding: .8rem .95rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}
.modal-section-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .4rem .75rem;
}
.modal-section-head h4 {
  margin: 0;
  font-size: var(--text-md);
  color: var(--accent-dark);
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
.modal-callout {
  display: grid;
  gap: .25rem;
}
.modal-callout p {
  margin: 0;
}
.bookmarklet-box {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .65rem 1rem;
  padding: .75rem .9rem;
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

/* ダミー帳票モック */
.mock-doc {
  display: grid;
  gap: .55rem;
  padding: .75rem .85rem;
  background: var(--paper);
  color: var(--ink);
  font-size: .74rem;
}
.mock-large {
  padding: 1.1rem 1.25rem;
  font-size: var(--text-base);
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
}
.mock-top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .35rem .5rem;
  padding-bottom: .45rem;
  border-bottom: 1px solid var(--line);
}
.mock-logo {
  display: inline-block;
  padding: .08rem .4rem;
  margin-right: .35rem;
  border-radius: .2rem;
  background: #141a24;
  color: #fff;
  font-weight: 800;
  font-size: .72rem;
  letter-spacing: .02em;
}
.mock-logo.dmc {
  background: #b7282e;
}
.mock-doc-type {
  font-weight: 700;
  color: var(--ink);
}
.mock-period-pill {
  padding: .08rem .45rem;
  border-radius: 999px;
  background: var(--surface-subtle);
  color: var(--accent-dark);
  font-size: .68rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.mock-period-pill.warn {
  background: var(--warning-bg);
  color: var(--warning-text);
}
.mock-kpi-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: .4rem;
}
.mock-kpi {
  display: grid;
  gap: .1rem;
  padding: .4rem .5rem;
  border: 1px solid var(--line);
  border-radius: .3rem;
  background: var(--surface-tint);
}
.mock-kpi.highlight {
  border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
  background: var(--accent-soft);
}
.mock-kpi.highlight-soft {
  border-color: color-mix(in srgb, var(--accent) 35%, var(--line));
}
.mock-kpi-label {
  font-size: .66rem;
  color: var(--muted);
}
.mock-kpi-val {
  font-size: .84rem;
  font-variant-numeric: tabular-nums;
  color: var(--accent-dark);
}
.mock-large .mock-kpi-val { font-size: 1rem; }
.mock-mini-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.mock-mini-table th,
.mock-mini-table td {
  padding: .24rem .35rem;
  border-top: 1px solid var(--line);
  text-align: start;
}
.mock-mini-table thead th {
  border-top: 0;
  color: var(--muted);
  font-size: .68rem;
  background: var(--surface-tint);
}
.mock-mini-table .num {
  text-align: end;
  white-space: nowrap;
}
.mock-mini-table .mono {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: .68rem;
  white-space: nowrap;
}
.mock-row-hi td {
  background: color-mix(in srgb, var(--accent-soft) 55%, var(--paper));
}
.mock-total td {
  font-weight: 700;
  background: var(--surface-subtle);
}
.mock-sub-note {
  font-size: .68rem;
  color: var(--muted);
  padding: .25rem .45rem;
  border-radius: .25rem;
  background: var(--surface-tint);
}
.mock-tag {
  display: inline-block;
  justify-self: start;
  padding: .1rem .45rem;
  border-radius: .25rem;
  background: var(--accent-soft);
  color: var(--accent-dark);
  font-size: .68rem;
  font-weight: 600;
}

/* 拡大モーダル */
.zoom-dialog {
  width: min(94vw, 46rem);
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 20px 48px -16px rgba(15, 23, 42, .4);
}
.zoom-dialog::backdrop {
  background: rgba(15, 23, 42, .45);
}
.zoom-dialog-inner {
  display: grid;
  gap: .85rem;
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
}
.zoom-caution {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
}

@media (max-width: 48rem) {
  .guide-shell {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
