<script setup lang="ts">
import { computed } from 'vue'
import type { ExportFilePart, ExportFormatDefinition, ExportResult } from '../../../export/index.ts'

const props = defineProps<{
  format: ExportFormatDefinition
  canGenerate: boolean
  hasSelectedMonths: boolean
  allExportValid: boolean
  exportResult: ExportResult | null
  exportedMessage: string
}>()

const emit = defineEmits<{
  generate: []
  downloadAll: []
  downloadPart: [part: ExportFilePart]
  markExportedOnly: []
}>()

const previewCsv = computed(() =>
  (props.exportResult?.csv ?? '').split(/\r?\n/).slice(0, 10).join('\n'),
)
</script>

<template>
  <section class="export-section" aria-label="CSV書き出しの実行">
    <div class="generate-row">
      <button
        class="button"
        type="button"
        :disabled="!canGenerate || !hasSelectedMonths"
        @click="emit('generate')"
      >
        CSV書き出しを作成（検証・プレビュー）
      </button>
    </div>

    <template v-if="exportResult">
      <p class="result-summary">
        対象仕訳：<strong>{{ exportResult.entryCount.toLocaleString() }}件</strong>
        （CSV <strong>{{ exportResult.rows.length.toLocaleString() }}行</strong>
        <template v-if="exportResult.excludedEntryCount > 0">
          ／ 銀行取引 {{ exportResult.excludedEntryCount }}件を除外
        </template>
        <template v-if="exportResult.parts.length === 1">
          ／ ファイル名 <code>{{ exportResult.parts[0].filename }}</code>
        </template>
        <template v-else-if="exportResult.parts.length > 1">
          ／ 上限 {{ format.maxRowsPerFile?.toLocaleString() }}行ごとに <strong>{{ exportResult.parts.length }}ファイルへ分割</strong>
        </template>
        ）
      </p>

      <div class="callout" :class="exportResult.issues.length ? 'error' : 'ok'">
        <p v-if="!exportResult.issues.length" class="validation-title">
          ✅ フォーマット検証OK（エラーなし・{{ exportResult.rows.length }}行）
        </p>
        <template v-else>
          <p class="validation-title" role="alert">
            ❗ フォーマット検証エラー（{{ exportResult.issues.length }}件・書き出し不可）
          </p>
          <ul class="issue-list">
            <li v-for="(issue, idx) in exportResult.issues.slice(0, 10)" :key="idx">
              {{ issue.row }}行目：{{ issue.message }}
            </li>
          </ul>
        </template>
      </div>

      <div v-if="exportResult.warnings.length" class="callout warning" role="status">
        <p class="validation-title">❓ 確認推奨（{{ exportResult.warnings.length }}件・このまま書き出しも可能です）</p>
        <ul class="issue-list">
          <li v-for="(w, idx) in exportResult.warnings" :key="idx">{{ w.message }}</li>
        </ul>
      </div>

      <div v-if="exportResult.rows.length" class="preview-block">
        <h3 class="preview-heading">CSV プレビュー（先頭10行）</h3>
        <pre class="code-box">{{ previewCsv }}</pre>
      </div>

      <div v-if="exportResult.parts.length > 1 && !exportResult.issues.length" class="parts-box">
        <p class="parts-title">ファイル上限のため {{ exportResult.parts.length }} パートに分割されました：</p>
        <ul class="parts-list">
          <li v-for="part in exportResult.parts" :key="part.filename">
            <code>{{ part.filename }}</code>（{{ part.rows.length }}行）
            <button class="mini-button" type="button" @click="emit('downloadPart', part)">個別DL</button>
          </li>
        </ul>
      </div>

      <div class="export-actions">
        <button
          class="button"
          type="button"
          :disabled="exportResult.issues.length > 0 || exportResult.rows.length === 0"
          @click="emit('downloadAll')"
        >
          {{ exportResult.parts.length > 1 ? `全${exportResult.parts.length}ファイルをダウンロードして書き出し済みにする` : 'CSVをダウンロードして書き出し済みにする' }}
        </button>
        <button
          class="button button-secondary"
          type="button"
          :disabled="!hasSelectedMonths"
          @click="emit('markExportedOnly')"
        >
          {{ allExportValid ? '書き出し日時のみ更新' : '書き出し済みとして記録' }}
        </button>
      </div>

      <p v-if="exportedMessage" class="status-text" role="status">{{ exportedMessage }}</p>
    </template>
  </section>
</template>

<style scoped>
.export-section { display: grid; gap: .7rem; }
.generate-row { display: flex; align-items: center; gap: .75rem; }
.result-summary { margin: 0; color: var(--muted); }
.result-summary strong { color: var(--ink); }
.validation-title { margin: 0; font-weight: 700; }
.issue-list { margin: .35rem 0 0; padding-inline-start: 1.2rem; display: grid; gap: .2rem; }
.preview-block { display: grid; gap: .35rem; }
.preview-heading { margin: 0; font-size: var(--text-xs); color: var(--muted); }
.code-box {
  margin: 0;
  padding: .6rem .75rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
  font-size: var(--text-xs);
  overflow-x: auto;
  line-height: 1.45;
}
.parts-box {
  padding: .6rem .8rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
}
.parts-title { margin: 0 0 .35rem; color: var(--muted); }
.parts-list { margin: 0; padding-inline-start: 1.2rem; display: grid; gap: .25rem; }
.export-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .65rem .9rem; }
.status-text { margin: 0; color: var(--accent-dark); font-weight: 600; }
</style>
