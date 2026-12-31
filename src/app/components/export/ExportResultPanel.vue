<script setup lang="ts">
import type { ExportFilePart, ExportFormatDefinition, ExportResult } from '../../../export/index.ts'

defineProps<{
  format: ExportFormatDefinition
  canGenerate: boolean
  hasSelectedMonths: boolean
  allExportValid: boolean
  exportResult: ExportResult | null
  exportedMessage: string
}>()

const emit = defineEmits<{
  exportAndDownload: []
  downloadPart: [part: ExportFilePart]
  markExportedOnly: []
}>()
</script>

<template>
  <section class="export-section" aria-label="CSV書き出しの実行">
    <div class="export-actions">
      <button
        class="button"
        type="button"
        :disabled="!canGenerate || !hasSelectedMonths"
        @click="emit('exportAndDownload')"
      >
        CSV を書き出してダウンロード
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

    <template v-if="exportResult">
      <p v-if="exportResult.issues.length === 0 && exportResult.rows.length > 0" class="result-summary">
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

      <div v-if="exportResult.issues.length > 0" class="callout error">
        <p class="validation-title" role="alert">
          ❗ フォーマット検証エラー（{{ exportResult.issues.length }}件・書き出し不可）
        </p>
        <ul class="issue-list">
          <li v-for="(issue, idx) in exportResult.issues.slice(0, 10)" :key="idx">
            {{ issue.row }}行目：{{ issue.message }}
          </li>
        </ul>
      </div>

      <div v-else-if="exportResult.rows.length === 0" class="callout">
        <p class="validation-title">選択中の期間に書き出し対象の仕訳はありません。</p>
      </div>

      <div v-if="exportResult.warnings.length" class="callout warning" role="status">
        <p class="validation-title">❓ 確認推奨（{{ exportResult.warnings.length }}件・このままインポートも可能です）</p>
        <ul class="issue-list">
          <li v-for="(w, idx) in exportResult.warnings" :key="idx">{{ w.message }}</li>
        </ul>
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

      <p v-if="exportedMessage" class="status-text" role="status">{{ exportedMessage }}</p>
    </template>
  </section>
</template>

<style scoped>
.export-section { display: grid; gap: .7rem; }
.export-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .65rem .9rem; }
.result-summary { margin: 0; color: var(--muted); }
.result-summary strong { color: var(--ink); }
.validation-title { margin: 0; font-weight: 700; }
.issue-list { margin: .35rem 0 0; padding-inline-start: 1.2rem; display: grid; gap: .2rem; }
.parts-box {
  padding: .6rem .8rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
}
.parts-title { margin: 0 0 .35rem; color: var(--muted); }
.parts-list { margin: 0; padding-inline-start: 1.2rem; display: grid; gap: .25rem; }
.status-text { margin: 0; color: var(--accent-dark); font-weight: 600; }
</style>
