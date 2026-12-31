<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CommonLedgerSettings } from '../../../domain/ledger/index.ts'
import type { ExportAccountKey, ExportFormatId } from '../../../export/index.ts'
import { getServiceDefinition, type ServiceId } from '../../services.ts'
import {
  YAYOI_TAG_OPTIONS,
  type SoftwareExportSettings,
} from '../../storage/exportStorage.ts'
import {
  EXPORT_ACCOUNT_CATALOG,
  FREEWAY_CODE_LABELS,
  resolveExportAccountDisplayName,
} from '../../workflow/exportRunner.ts'

const props = defineProps<{
  format: ExportFormatId
  settings: SoftwareExportSettings
  commonLedgerSettings: CommonLedgerSettings
  enabledServices: readonly ServiceId[]
  serviceTags: Readonly<Record<ServiceId, string>>
  savedMessage: string
  isDirty: boolean
}>()

const emit = defineEmits<{
  save: [showMessage: boolean]
  clearSavedMessage: []
}>()

const newAliasKey = ref<ExportAccountKey | ''>('')

watch(
  () => props.format,
  () => {
    newAliasKey.value = ''
  },
)

const configuredAliasKeys = computed(() =>
  EXPORT_ACCOUNT_CATALOG.filter(item => Object.hasOwn(props.settings.accountAliases, item.key)),
)
const availableAliasKeys = computed(() =>
  EXPORT_ACCOUNT_CATALOG.filter(item => !Object.hasOwn(props.settings.accountAliases, item.key)),
)

const serviceTagPreviewItems = computed(() =>
  props.enabledServices.map(sid => ({
    id: sid,
    label: getServiceDefinition(sid).label,
    tag: props.serviceTags[sid] || getServiceDefinition(sid).defaultTag,
  })),
)

const freewayUseSubCodes = computed<boolean>({
  get: () => props.settings.subAccountMode === 'custom',
  set: (val) => {
    props.settings.subAccountMode = val ? 'custom' : 'none'
    props.settings.useSubAccounts = val
  },
})

const settingsSummary = computed(() => {
  const cfg = props.settings
  const subLabel = props.format === 'freeway'
    ? (cfg.subAccountMode === 'custom' ? '補助コードあり' : '補助コードなし')
    : cfg.subAccountMode === 'service'
      ? '補助科目：サービスタグ'
      : cfg.subAccountMode === 'custom'
        ? '補助科目：個別設定'
        : '補助科目なし'
  const parts: string[] = [
    cfg.useTaxCategory ? '税区分あり' : '税区分なし',
    subLabel,
    cfg.includeServiceTagInDescription ? '摘要タグあり' : '摘要タグなし',
  ]
  if (props.format !== 'freeway') {
    const aliasCount = Object.keys(cfg.accountAliases).length
    if (aliasCount > 0) parts.push(`科目名変換 ${aliasCount}件`)
  } else {
    parts.push(`会社コード ${cfg.freewayCompanyCode || '0'}`)
  }
  return parts.join(' ／ ')
})

function yayoiTagColor(value: string | undefined): string | undefined {
  return YAYOI_TAG_OPTIONS.find(o => o.value === value)?.color
}

function accountName(key: ExportAccountKey): string {
  return resolveExportAccountDisplayName(key, props.commonLedgerSettings)
}

function subFieldLabel(item: (typeof EXPORT_ACCOUNT_CATALOG)[number]): string {
  const resolved = accountName(item.key)
  if (item.key === 'advance') return `${resolved}（過剰送金）`
  if (item.key === 'settlementPayments') return `${resolved}（週締め前返還）`
  return resolved
}

function addAliasMapping(): void {
  const key = newAliasKey.value || availableAliasKeys.value[0]?.key
  if (!key) return
  props.settings.accountAliases[key] = accountName(key)
  newAliasKey.value = ''
  emit('clearSavedMessage')
}

function removeAliasMapping(key: ExportAccountKey): void {
  delete props.settings.accountAliases[key]
  emit('clearSavedMessage')
}
</script>

<template>
  <details class="settings-accordion">
    <summary class="settings-summary">
      <span class="settings-summary-title">書き出し設定（科目名・税区分・補助科目）</span>
      <span class="settings-summary-meta">
        <span class="settings-summary-value">{{ settingsSummary }}</span>
        <span v-if="isDirty" class="status-pill pending">未保存</span>
      </span>
    </summary>

    <form class="settings-body" @submit.prevent="emit('save', true)" @input="emit('clearSavedMessage')">
      <section class="settings-section" aria-label="基本オプション">
        <h4 class="section-heading">基本オプション</h4>
        <div class="option-list">
          <label class="check-option">
            <input v-model="settings.useTaxCategory" type="checkbox">
            <span>税区分を CSV に書き出す<small class="option-hint">（OFF で空欄・ソフト設定任せ）</small></span>
          </label>
          <label class="check-option">
            <input v-model="settings.includeServiceTagInDescription" type="checkbox">
            <span>摘要の先頭にサービスタグを付ける<small class="option-hint">（例: [{{ serviceTagPreviewItems[0]?.tag || 'Uber' }}]）</small></span>
          </label>
          <label v-if="format === 'freeway'" class="check-option">
            <input v-model="freewayUseSubCodes" type="checkbox">
            <span>補助コードを使用する</span>
          </label>
        </div>
        <label v-if="format === 'freeway'" class="option-field">
          <span>会社コード（無料版は 0）</span>
          <input v-model.trim="settings.freewayCompanyCode" type="text" inputmode="numeric" maxlength="10">
        </label>
      </section>

      <section v-if="format !== 'freeway'" class="settings-section" aria-label="補助科目設定">
        <h4 class="section-heading">補助科目</h4>
        <div class="radio-group" role="radiogroup" aria-label="補助科目の設定方法">
          <label class="radio-option">
            <input v-model="settings.subAccountMode" type="radio" value="service">
            <span>サービスタグを補助科目とする（推奨）</span>
          </label>
          <label class="radio-option">
            <input v-model="settings.subAccountMode" type="radio" value="custom">
            <span>補助科目を個別に設定する</span>
          </label>
          <label class="radio-option">
            <input v-model="settings.subAccountMode" type="radio" value="none">
            <span>補助科目を使用しない</span>
          </label>
        </div>
        <div v-if="settings.subAccountMode === 'service'" class="sub-preview-box">
          <template v-if="serviceTagPreviewItems.length">
            <span class="sub-preview-note">現金・普通預金を除く科目へ自動出力：</span>
            <span
              v-for="item in serviceTagPreviewItems"
              :key="item.id"
              class="tag-preview-chip"
            >
              {{ item.label }} → <strong>{{ item.tag }}</strong>
            </span>
          </template>
          <span v-else class="sub-preview-note">
            現金・普通預金を除く科目へ各サービスのタグ名を自動出力します（サービスを有効にすると一覧が表示されます）。
          </span>
        </div>
        <div v-else-if="settings.subAccountMode === 'custom'" class="sub-grid">
          <label v-for="item in EXPORT_ACCOUNT_CATALOG" :key="item.key" class="sub-field">
            <span>{{ subFieldLabel(item) }}</span>
            <input
              v-model="settings.subAccounts[item.key]"
              class="inline-input"
              type="text"
              :placeholder="item.subPlaceholder ?? ''"
            >
          </label>
        </div>
      </section>

      <section v-if="format === 'yayoi'" class="settings-section" aria-label="付箋1設定">
        <h4 class="section-heading">付箋1（サービス別色分け）</h4>
        <div v-if="serviceTagPreviewItems.length" class="yayoi-tag-grid">
          <label v-for="item in serviceTagPreviewItems" :key="item.id" class="yayoi-tag-field">
            <span class="yayoi-tag-label">
              <span
                class="tag-color-dot"
                :class="{ 'is-empty': !yayoiTagColor(settings.yayoiServiceTags[item.id]) }"
                :style="yayoiTagColor(settings.yayoiServiceTags[item.id]) ? { backgroundColor: yayoiTagColor(settings.yayoiServiceTags[item.id]) } : undefined"
                aria-hidden="true"
              />
              <span>{{ item.label }}</span>
            </span>
            <select v-model="settings.yayoiServiceTags[item.id]" class="inline-select">
              <option v-for="opt in YAYOI_TAG_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </label>
        </div>
        <p v-else class="muted-note">利用するサービスを有効にすると、サービスごとの付箋色を設定できます。</p>
      </section>

      <section v-if="format !== 'freeway'" class="settings-section" aria-label="ソフト向け科目名マッピング">
        <h4 class="section-heading">ソフト向け科目名マッピング</h4>
        <table v-if="configuredAliasKeys.length" class="sheet-table alias-table">
          <thead>
            <tr>
              <th scope="col">帳簿の科目名</th>
              <th scope="col">書き出し先の科目名</th>
              <th scope="col" class="alias-ops-col"><span class="sr-only">操作</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in configuredAliasKeys" :key="item.key">
              <td class="alias-source">{{ accountName(item.key) }}</td>
              <td>
                <input
                  v-model="settings.accountAliases[item.key]"
                  class="inline-input"
                  type="text"
                  placeholder="ソフトの科目名"
                >
              </td>
              <td class="alias-ops-col">
                <button class="mini-button" type="button" @click="removeAliasMapping(item.key)">削除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted-note">帳簿の科目名をそのまま使用しています。</p>

        <div v-if="availableAliasKeys.length" class="alias-adder">
          <select v-model="newAliasKey" class="inline-select" aria-label="マッピングを追加する科目">
            <option value="" disabled>科目を選択…</option>
            <option v-for="item in availableAliasKeys" :key="item.key" :value="item.key">
              {{ accountName(item.key) }}
            </option>
          </select>
          <button class="mini-button" type="button" @click="addAliasMapping">＋ マッピングを追加</button>
        </div>
      </section>

      <section v-if="format === 'freeway' && settings.subAccountMode === 'custom'" class="settings-section" aria-label="補助コード設定">
        <h4 class="section-heading">補助コード設定（4桁）</h4>
        <div class="sub-grid">
          <label v-for="item in EXPORT_ACCOUNT_CATALOG" :key="item.key" class="sub-field">
            <span>{{ accountName(item.key) }}</span>
            <input
              v-model="settings.subAccounts[item.key]"
              class="inline-input"
              type="text"
              placeholder="例: 0001"
            >
          </label>
        </div>
      </section>

      <section v-if="format === 'freeway'" class="settings-section" aria-label="4桁科目コード設定">
        <details class="mapping-details">
          <summary>フリーウェイ経理 4桁科目コード設定</summary>
          <div class="code-grid">
            <label v-for="item in FREEWAY_CODE_LABELS" :key="item.key" class="code-field">
              <span>{{ item.label }}</span>
              <input
                v-model.trim="settings.freewayAccountCodes[item.key]"
                class="inline-input"
                type="text"
                inputmode="numeric"
                maxlength="4"
              >
            </label>
          </div>
        </details>
      </section>

      <div class="settings-footer">
        <button class="mini-button primary" type="submit" :disabled="!isDirty && settings.configured">設定を保存</button>
        <span v-if="isDirty" class="unsaved-text" role="status">未保存の変更があります</span>
        <span v-else-if="savedMessage" class="saved-text" role="status">{{ savedMessage }}</span>
      </div>
    </form>
  </details>
</template>

<style scoped>
.settings-accordion {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
}
.settings-summary {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .35rem .8rem;
  padding: .65rem .95rem;
  border-radius: var(--radius-control);
  cursor: pointer;
  list-style: none;
}
.settings-summary:hover {
  background: var(--surface-tint);
}
.settings-accordion[open] .settings-summary {
  border-radius: var(--radius-control) var(--radius-control) 0 0;
}
.settings-summary::-webkit-details-marker { display: none; }
.settings-summary-title { font-weight: 700; color: var(--ink); }
.settings-summary-title::before { content: '▸ '; color: var(--muted); }
.settings-accordion[open] .settings-summary-title::before { content: '▾ '; }
.settings-summary-meta {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem;
}
.settings-summary-value { font-size: var(--text-xs); color: var(--muted); }
.settings-body {
  display: grid;
  gap: 1.05rem;
  padding: 1.05rem 1.1rem;
  border-top: 1px solid var(--line);
  background: var(--paper);
  border-radius: 0 0 var(--radius-control) var(--radius-control);
}
.settings-section {
  display: grid;
  gap: .55rem;
}
.settings-section + .settings-section {
  padding-top: 1.05rem;
  border-top: 1px solid var(--line);
}
.section-heading {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 700;
  color: var(--ink);
}
.option-list {
  display: grid;
  gap: .45rem;
}
.check-option {
  display: inline-flex;
  align-items: center;
  gap: .45rem;
  cursor: pointer;
}
.check-option input { accent-color: var(--accent); }
.option-hint {
  color: var(--muted);
  font-size: var(--text-xs);
  margin-inline-start: .2rem;
}
.radio-group {
  display: grid;
  gap: .4rem;
}
.radio-option {
  display: inline-flex;
  align-items: center;
  gap: .45rem;
  cursor: pointer;
}
.radio-option input { accent-color: var(--accent); }
.sub-preview-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .35rem .5rem;
  padding: .45rem .65rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
  font-size: var(--text-xs);
}
.sub-preview-note {
  color: var(--muted);
}
.tag-preview-chip {
  display: inline-flex;
  align-items: center;
  gap: .2rem;
  padding: .08rem .45rem;
  border: 1px solid var(--line);
  border-radius: .25rem;
  background: var(--paper);
  color: var(--ink);
  font-size: var(--text-xs);
}
.yayoi-tag-grid {
  display: flex;
  flex-wrap: wrap;
  gap: .6rem .85rem;
}
.yayoi-tag-field {
  display: inline-flex;
  align-items: center;
  gap: .55rem;
  padding: .35rem .6rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
  font-size: var(--text-xs);
  color: var(--ink);
}
.yayoi-tag-label {
  display: inline-flex;
  align-items: center;
  gap: .38rem;
  font-weight: 600;
}
.tag-color-dot {
  width: .65rem;
  height: .65rem;
  border-radius: 50%;
  display: inline-block;
  flex: none;
}
.tag-color-dot.is-empty {
  border: 1px dashed var(--muted);
  background: transparent;
}
.option-field { display: grid; gap: .25rem; font-size: var(--text-xs); color: var(--muted); max-width: 14rem; }
.option-field input {
  padding: .28rem .5rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  color: var(--ink);
  font-size: var(--text-base);
}
.muted-note { margin: 0; color: var(--muted); font-size: var(--text-xs); }
.alias-table {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
}
.alias-table td { vertical-align: middle; }
.alias-source { font-weight: 600; white-space: nowrap; width: 12rem; }
.alias-ops-col { text-align: end; width: 1%; white-space: nowrap; }
.inline-input,
.inline-select {
  padding: .25rem .5rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  color: var(--ink);
  font-size: var(--text-base);
}
.inline-input { width: min(100%, 14rem); }
.alias-adder { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; }
.sub-grid,
.code-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: .55rem;
}
.sub-field,
.code-field {
  display: grid;
  gap: .2rem;
  font-size: var(--text-xs);
  color: var(--muted);
}
.mapping-details {
  padding: .5rem .7rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
}
.mapping-details summary { cursor: pointer; font-weight: 600; }
.settings-footer {
  display: flex;
  align-items: center;
  gap: .75rem;
  padding-top: .95rem;
  border-top: 1px solid var(--line);
}
.saved-text { font-size: var(--text-xs); color: var(--accent-dark); font-weight: 600; }
</style>
