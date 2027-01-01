<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import {
  ChartOfAccounts,
  accountOptions,
  initialCommonLedgerSettings,
  type LedgerTaxMode,
  type SimplifiedBusinessClass,
} from '../../domain/ledger/index.ts'
import {
  buildDmcPreviewScenarios,
  buildRocketNowPreviewScenarios,
  buildUberPreviewScenarios,
  type ActivityScenarioCase,
} from '../../domain/scenarios.ts'
import { sliceUberStatementForYear, type UberPdfYearBoundaryMode } from '../../domain/uberPdf/index.ts'
import { formatMoney } from '../../util/formatters.ts'
import ActivityScenarioPreview from '../components/ActivityScenarioPreview.vue'
import { useUnsavedChangesGuard } from '../composables/useUnsavedChangesGuard.ts'
import { useYearContext } from '../composables/useYearContext.ts'
import { getServiceDefinition, serviceIds, services, type ServiceId } from '../services.ts'
import {
  getCommonLedgerSettings,
  getServiceSettings,
  initialBankSettings,
  initialOpeningSettings,
  type OpeningBalanceSettings,
  type ServiceYearSettings,
} from '../storage/yearsStorage.ts'

const props = defineProps<{ year: number }>()

const { store, activeData, enabledServiceIds, visibleServices } = useYearContext(() => props.year)

const commonDraft = ref(initialCommonLedgerSettings(getCommonLedgerSettings(store.years, props.year)))
const bankDraft = ref(initialBankSettings(store.years.bankSettings[props.year]))
const serviceDrafts = reactive<Record<ServiceId, ServiceYearSettings>>({
  uber: getServiceSettings(store.years, props.year, 'uber'),
  demaekan: getServiceSettings(store.years, props.year, 'demaekan'),
  rocketnow: getServiceSettings(store.years, props.year, 'rocketnow'),
})
const status = ref('')

function syncDrafts(y: number = props.year): void {
  commonDraft.value = initialCommonLedgerSettings(getCommonLedgerSettings(store.years, y))
  bankDraft.value = initialBankSettings(store.years.bankSettings[y])
  for (const sid of serviceIds) {
    serviceDrafts[sid] = getServiceSettings(store.years, y, sid)
  }
  status.value = ''
}

watch(() => props.year, (y) => {
  syncDrafts(y)
})

function normalizeServiceDraft(sid: ServiceId, s: ServiceYearSettings): ServiceYearSettings {
  const defaultOpeningMode = sid === 'demaekan' || sid === 'rocketnow' ? 'manual' : 'auto'
  return {
    descriptionTag: s.descriptionTag.trim() || getServiceDefinition(sid).defaultTag,
    omitCashOffsetAsCashSale: Boolean(s.omitCashOffsetAsCashSale),
    openingSettings: initialOpeningSettings(s.openingSettings, defaultOpeningMode),
    uberPdfYearBoundaryMode: s.uberPdfYearBoundaryMode === 'closing-date' ? 'closing-date' : 'split',
  }
}

const isDirty = computed(() => {
  const savedCommon = initialCommonLedgerSettings(getCommonLedgerSettings(store.years, props.year))
  const savedBank = initialBankSettings(store.years.bankSettings[props.year])
  const currentCommon = initialCommonLedgerSettings(commonDraft.value)
  const currentBank = initialBankSettings(bankDraft.value)
  if (JSON.stringify(currentCommon) !== JSON.stringify(savedCommon)) return true
  if (JSON.stringify(currentBank) !== JSON.stringify(savedBank)) return true

  for (const sid of serviceIds) {
    const savedSvc = getServiceSettings(store.years, props.year, sid)
    const currentSvc = normalizeServiceDraft(sid, serviceDrafts[sid])
    if (JSON.stringify(currentSvc) !== JSON.stringify(savedSvc)) return true
  }
  return false
})

useUnsavedChangesGuard(isDirty)

const isCustomAdvanced = computed(() => {
  const defaults = initialCommonLedgerSettings()
  if (Object.values(commonDraft.value.accountNames).some(v => Boolean(v && v.trim()))) return true
  if (commonDraft.value.descriptionTag !== defaults.descriptionTag) return true
  if (!bankDraft.value.useIntermediateAccount) return true
  for (const sid of enabledServiceIds.value) {
    const d = serviceDrafts[sid]
    if (d.omitCashOffsetAsCashSale) return true
    if (sid === 'uber' && d.uberPdfYearBoundaryMode === 'closing-date') return true
    if (d.descriptionTag.trim() !== getServiceDefinition(sid).defaultTag) return true
  }
  return false
})

const uberAutoOpeningEstimate = computed<number | null>(() => {
  const stmts = activeData.value?.services.uber?.uberStatements ?? []
  const valid = stmts.filter(s => s.period !== null).sort((a, b) => a.period!.startDate.localeCompare(b.period!.startDate))
  if (valid.length === 0) return null
  const slice = sliceUberStatementForYear(
    valid[0],
    props.year,
    serviceDrafts.uber.uberPdfYearBoundaryMode ?? 'split',
  )
  return slice.openingBalanceAtYearStart
})

const taxModeOptions: readonly { value: LedgerTaxMode; label: string }[] = [
  { value: 'exempt', label: '免税事業者（すべて対象外）' },
  { value: 'taxable', label: '課税事業者・本則／2割特例（売上・支払手数料は課税10%税込）' },
  { value: 'simplified', label: '課税事業者・簡易課税（売上は課税売上10%税込＋事業区分）' },
]

const simplifiedClasses: readonly { value: SimplifiedBusinessClass; label: string }[] = [
  { value: '1', label: '第一種（卸売業）' },
  { value: '2', label: '第二種（小売業）' },
  { value: '3', label: '第三種（製造業等）' },
  { value: '4', label: '第四種（その他）' },
  { value: '5', label: '第五種（サービス業・運輸通信業等）' },
  { value: '6', label: '第六種（不動産業）' },
]

function applyPersonalBankAccounts(): void {
  commonDraft.value.accountNames.bankIn = '事業主貸'
  commonDraft.value.accountNames.bankOut = '事業主借'
  bankDraft.value.useIntermediateAccount = false
  status.value = ''
}

function resetBankAccounts(): void {
  commonDraft.value.accountNames.bankIn = ''
  commonDraft.value.accountNames.bankOut = ''
  bankDraft.value.useIntermediateAccount = true
  status.value = ''
}

function save(): void {
  const normalizedServices: Partial<Record<ServiceId, Partial<ServiceYearSettings>>> = {}
  for (const sid of serviceIds) {
    normalizedServices[sid] = normalizeServiceDraft(sid, serviceDrafts[sid])
  }
  store.updateAllLedgerRules(props.year, {
    common: commonDraft.value,
    bankSettings: bankDraft.value,
    serviceSettings: normalizedServices,
  })
  syncDrafts(props.year)
  status.value = `${props.year}年度の記帳ルールを保存しました。`
}

const previewAccounts = computed(() => new ChartOfAccounts(commonDraft.value.accountNames).accounts)

const previewCases = computed<ActivityScenarioCase[]>(() => {
  const targets = enabledServiceIds.value.length > 0 ? enabledServiceIds.value : (['uber'] as ServiceId[])
  const list: ActivityScenarioCase[] = []
  for (const sid of targets) {
    const svc = serviceDrafts[sid]
    const common = {
      ...commonDraft.value,
      descriptionTag: svc.descriptionTag.trim() || getServiceDefinition(sid).defaultTag,
    }
    if (sid === 'demaekan') {
      list.push(
        ...buildDmcPreviewScenarios(
          props.year,
          common,
          { omitCashOffsetAsCashSale: svc.omitCashOffsetAsCashSale },
          bankDraft.value.useIntermediateAccount,
        ),
      )
    } else if (sid === 'rocketnow') {
      list.push(
        ...buildRocketNowPreviewScenarios(
          props.year,
          common,
          bankDraft.value.useIntermediateAccount,
        ),
      )
    } else {
      list.push(
        ...buildUberPreviewScenarios(props.year, common, {
          omitCashOffsetAsCashSale: svc.omitCashOffsetAsCashSale,
          useIntermediateAccount: bankDraft.value.useIntermediateAccount,
        }),
      )
    }
  }
  return list
})

function setOpeningMode(sid: ServiceId, mode: OpeningBalanceSettings['mode']): void {
  serviceDrafts[sid].openingSettings.mode = mode
  status.value = ''
}

function setUberBoundaryMode(mode: UberPdfYearBoundaryMode): void {
  serviceDrafts.uber.uberPdfYearBoundaryMode = mode
  status.value = ''
}
void services
</script>

<template>
  <section class="detail-layout settings-layout" aria-labelledby="section-heading">
    <form class="detail-panel main-frame settings-form" @submit.prevent="save" @input="status = ''">
      <header class="settings-header">
        <div>
          <h2 class="panel-title">基本の記帳ルール</h2>
          <p class="panel-note">
            全員が確認する項目（消費税区分・前期からの繰越残高）だけを表に並べています。
          </p>
        </div>
        <div class="header-actions">
          <button class="button" type="submit" :disabled="!isDirty">設定を保存</button>
          <p v-if="isDirty" class="unsaved-text" role="status">未保存の変更があります</p>
          <p v-else-if="status" class="status-text" role="status">{{ status }}</p>
        </div>
      </header>

      <!-- 基本項目 1: 消費税区分 -->
      <section class="settings-section" aria-labelledby="tax-settings-heading">
        <h3 id="tax-settings-heading" class="section-title">1. 消費税の申告区分</h3>
        <div class="settings-grid">
          <div class="field">
            <label for="tax-mode">申告区分</label>
            <select id="tax-mode" v-model="commonDraft.taxMode">
              <option v-for="opt in taxModeOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>
          <div v-if="commonDraft.taxMode === 'simplified'" class="field">
            <label for="simplified-class">簡易課税の事業区分</label>
            <select id="simplified-class" v-model="commonDraft.simplifiedClass">
              <option v-for="cls in simplifiedClasses" :key="cls.value" :value="cls.value">{{ cls.label }}</option>
            </select>
          </div>
        </div>
      </section>

      <!-- 基本項目 2: 前期からの繰越残高 -->
      <section class="settings-section" aria-labelledby="opening-settings-heading">
        <h3 id="opening-settings-heading" class="section-title">2. 前期からの繰越残高（期首残高）</h3>
        <p class="section-note">
          前年末締め・当年 1 月着金分など、前年度から引き継ぐ未決済残高を設定します（初年度や繰越なしの場合は 0 円のままで構いません）。
        </p>

        <div v-if="visibleServices.length === 0" class="callout">
          利用するサービスがまだ選択されていません。
          <RouterLink class="text-link inline-link" :to="{ name: 'import', params: { year } }">1. 明細を取り込む</RouterLink>
          から利用サービスを選択してください。
        </div>

        <div v-else class="opening-cards">
          <article v-for="svc in visibleServices" :key="svc.id" class="opening-card">
            <h4 class="opening-card-title">
              <span class="svc-dot" :class="`svc-${svc.id}`" aria-hidden="true" />
              <span>{{ svc.label }}</span>
            </h4>

            <template v-if="svc.id === 'uber'">
              <div class="radio-stack">
                <label class="radio-line">
                  <input
                    type="radio"
                    name="uber-opening-mode"
                    value="auto"
                    :checked="serviceDrafts.uber.openingSettings.mode === 'auto'"
                    @change="setOpeningMode('uber', 'auto')"
                  >
                  <span>
                    自動補完を使う（推奨）
                    <small class="inline-hint">
                      <template v-if="uberAutoOpeningEstimate !== null">
                        最古の週明細 PDF の開始残高から自動反映：<strong>{{ formatMoney(uberAutoOpeningEstimate) }}円</strong>
                      </template>
                      <template v-else>
                        最古の週明細 PDF の開始残高から自動補完します
                      </template>
                    </small>
                  </span>
                </label>
                <label class="radio-line">
                  <input
                    type="radio"
                    name="uber-opening-mode"
                    value="manual"
                    :checked="serviceDrafts.uber.openingSettings.mode === 'manual'"
                    @change="setOpeningMode('uber', 'manual')"
                  >
                  <span>手動で期首残高を入力する</span>
                </label>
              </div>

              <div v-if="serviceDrafts.uber.openingSettings.mode === 'manual'" class="opening-inputs">
                <div class="field">
                  <label for="uber-opening-receivable">売掛金（円）</label>
                  <input id="uber-opening-receivable" v-model.number="serviceDrafts.uber.openingSettings.receivable" type="number" min="0" step="1">
                </div>
                <div class="field">
                  <label for="uber-opening-deposits">預り金（円）</label>
                  <input id="uber-opening-deposits" v-model.number="serviceDrafts.uber.openingSettings.depositsHeld" type="number" min="0" step="1">
                </div>
                <div class="field">
                  <label for="uber-opening-advance">仮払金（円）</label>
                  <input id="uber-opening-advance" v-model.number="serviceDrafts.uber.openingSettings.advance" type="number" min="0" step="1">
                </div>
              </div>
            </template>

            <template v-else>
              <div class="opening-inputs">
                <div class="field">
                  <label :for="`${svc.id}-opening-receivable`">期首売掛金（円）</label>
                  <input
                    :id="`${svc.id}-opening-receivable`"
                    v-model.number="serviceDrafts[svc.id].openingSettings.receivable"
                    type="number"
                    min="0"
                    step="1"
                  >
                  <small>前年末締め・当年 1 月着金分がある場合はその売掛金額を入力（既定 0 円）。</small>
                </div>
              </div>
            </template>
          </article>
        </div>
      </section>

      <!-- 上級設定アコーディオン（既定は閉） -->
      <section class="settings-section">
        <details class="advanced-accordion">
          <summary class="advanced-summary">
            <span class="advanced-title">既存の帳簿スタイルに合わせる（上級者向け・通常は変更不要）</span>
            <span class="status-pill" :class="isCustomAdvanced ? 'pending' : 'muted'">
              {{ isCustomAdvanced ? 'カスタム設定あり' : 'すべて標準設定' }}
            </span>
          </summary>

          <div class="advanced-body">
            <!-- 1. 現金代引の記帳スタイル -->
            <div class="adv-block">
              <h4>現金代引相殺の記帳方式</h4>
              <p class="section-note">
                原則は「預り金」を経由して総額と相殺を分けて記帳します。過去帳簿に合わせて相殺分を「現金／売上」へ圧縮したい場合のみ省略を選択してください。
              </p>
              <div class="adv-service-checks">
                <label v-if="enabledServiceIds.includes('uber') || enabledServiceIds.length === 0" class="check-line">
                  <input v-model="serviceDrafts.uber.omitCashOffsetAsCashSale" type="checkbox">
                  <span>
                    <strong>Uber Eats</strong>：相殺分を「現金／売上」として省略記帳する
                  </span>
                </label>
                <label v-if="enabledServiceIds.includes('demaekan') || enabledServiceIds.length === 0" class="check-line">
                  <input v-model="serviceDrafts.demaekan.omitCashOffsetAsCashSale" type="checkbox">
                  <span>
                    <strong>出前館</strong>：相殺分を「現金／売上」として省略記帳する
                  </span>
                </label>
              </div>
            </div>

            <!-- 2. 銀行入出金の消込スタイル -->
            <div class="adv-block">
              <h4>銀行入出金の消込スタイル（中間科目）</h4>
              <p class="section-note">
                銀行明細を会計ソフト側の口座連携で取り込む前提のため、中間科目（未収入金・未払金）を使うと 1 対 1 で消込しやすくなります。
              </p>
              <div class="radio-stack">
                <label class="radio-line">
                  <input v-model="bankDraft.useIntermediateAccount" type="radio" name="useIntermediateAccount" :value="true">
                  <span>中間科目（未収入金・未払金）を使う（既定・推奨）</span>
                </label>
                <label class="radio-line">
                  <input v-model="bankDraft.useIntermediateAccount" type="radio" name="useIntermediateAccount" :value="false">
                  <span>使わない（売掛金・預り金のまま会計ソフト側で直接消込する）</span>
                </label>
              </div>
            </div>

            <!-- 3. 年またぎ週の計上基準 (Uber PDF) -->
            <div v-if="enabledServiceIds.includes('uber') || enabledServiceIds.length === 0" class="adv-block">
              <h4>年またぎ週（12月末〜1月初）の計上基準（Uber Eats）</h4>
              <div class="radio-stack">
                <label class="radio-line">
                  <input
                    type="radio"
                    name="uber-boundary-mode"
                    value="split"
                    :checked="serviceDrafts.uber.uberPdfYearBoundaryMode !== 'closing-date'"
                    @change="setUberBoundaryMode('split')"
                  >
                  <span>12/31 境界で自動按分（既定・原則）</span>
                </label>
                <label class="radio-line">
                  <input
                    type="radio"
                    name="uber-boundary-mode"
                    value="closing-date"
                    :checked="serviceDrafts.uber.uberPdfYearBoundaryMode === 'closing-date'"
                    @change="setUberBoundaryMode('closing-date')"
                  >
                    <span>週の最終日（締め日）の年度へ一括計上</span>
                </label>
              </div>
            </div>

            <!-- 4. サービスタグ & 勘定科目名 -->
            <div class="adv-block">
              <h4>サービス別タグ（補助科目／摘要タグ）と勘定科目名</h4>
              <div class="tag-grid">
                <div v-for="svc in visibleServices" :key="`tag-${svc.id}`" class="field">
                  <label :for="`tag-${svc.id}`">{{ svc.label }} タグ</label>
                  <input
                    :id="`tag-${svc.id}`"
                    v-model.trim="serviceDrafts[svc.id].descriptionTag"
                    type="text"
                    :placeholder="svc.defaultTag"
                  >
                </div>
              </div>

              <div class="account-presets">
                <button class="mini-button" type="button" @click="applyPersonalBankAccounts">
                  家計用口座（事業主貸・事業主借）をセット
                </button>
                <button class="mini-button" type="button" @click="resetBankAccounts">
                  銀行口座を既定（普通預金）に戻す
                </button>
              </div>

              <div class="account-table-wrap">
                <table class="account-table">
                  <thead>
                    <tr>
                      <th scope="col">用途</th>
                      <th scope="col">勘定科目名</th>
                      <th scope="col">既定・補足</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="option in accountOptions" :key="option.key">
                      <th scope="row">
                        <label :for="`ledger-account-${option.key}`">{{ option.label }}</label>
                      </th>
                      <td>
                        <input
                          :id="`ledger-account-${option.key}`"
                          v-model.trim="commonDraft.accountNames[option.key]"
                          class="account-input"
                          type="text"
                          :placeholder="option.defaultName"
                          :list="option.example ? `ledger-example-${option.key}` : undefined"
                        >
                        <datalist v-if="option.example" :id="`ledger-example-${option.key}`">
                          <option :value="option.example">{{ option.description }}</option>
                        </datalist>
                      </td>
                      <td class="account-help">
                        既定: {{ option.defaultName }}<template v-if="option.example"> ／ {{ option.description }}は「{{ option.example }}」</template>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- 5. 仕訳パターンプレビュー -->
            <details class="preview-accordion">
              <summary class="preview-summary">現在の設定で生成される仕訳パターンプレビューを表示</summary>
              <div class="preview-body">
                <ActivityScenarioPreview
                  :cases="previewCases"
                  :accounts="previewAccounts"
                  title="仕訳パターンプレビュー"
                  description="上記の設定変更に応じてリアルタイムに仕訳が変化します。"
                />
              </div>
            </details>
          </div>
        </details>
      </section>

      <div v-if="isDirty" class="save-bar-bottom">
        <span class="unsaved-text">未保存の変更があります</span>
        <button class="button" type="submit">変更を保存</button>
      </div>
    </form>

    <!-- 下部パイプラインフッター -->
    <footer class="pipeline-footer">
      <RouterLink class="button button-secondary" :to="{ name: 'import', params: { year } }">
        ← 1. 明細を取り込む
      </RouterLink>
      <RouterLink class="button" :to="{ name: 'review', params: { year } }">
        次へ：3. 残高確認 →
      </RouterLink>
    </footer>
  </section>
</template>

<style scoped>
.settings-layout {
  display: grid;
  align-content: start;
  gap: .9rem;
}
.settings-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  flex-wrap: wrap;
  padding-bottom: .9rem;
  border-bottom: 1px solid var(--line);
}
.settings-header > div:first-child { flex: 1 1 20rem; min-width: 0; }
.header-actions { display: flex; flex-direction: column; align-items: flex-end; gap: .3rem; flex: none; }
.settings-section + .settings-section {
  margin-top: 1.35rem;
  padding-top: 1.15rem;
  border-top: 1px solid var(--line);
}
.section-title { margin: 0 0 .55rem; font-size: var(--text-md); color: var(--ink); }
.section-note { margin: 0 0 .65rem; color: var(--muted); line-height: 1.5; }
.settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr)); gap: 1rem; }
.settings-grid > .field { min-width: 0; }
.opening-cards { display: grid; gap: .75rem; }
.opening-card {
  padding: .8rem .95rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
  display: grid;
  gap: .55rem;
}
.opening-card-title {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: .45rem;
  font-size: var(--text-md);
  font-weight: 800;
  color: var(--ink);
}
.opening-inputs { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: .75rem; }
.radio-stack { display: grid; gap: .45rem; }
.radio-line, .check-line { display: flex; align-items: flex-start; gap: .5rem; cursor: pointer; }
.radio-line input, .check-line input { margin-top: .22rem; accent-color: var(--accent); flex: none; }
.inline-hint { display: block; color: var(--muted); margin-top: .1rem; }
.inline-link { min-height: auto; font-size: inherit; }

.advanced-accordion {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-subtle);
}
.advanced-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .4rem .8rem;
  padding: .75rem .95rem;
  cursor: pointer;
  list-style: none;
}
.advanced-summary::-webkit-details-marker { display: none; }
.advanced-title { font-weight: 700; color: var(--ink); }
.advanced-title::before { content: '▸ '; color: var(--muted); }
.advanced-accordion[open] .advanced-title::before { content: '▾ '; }
.advanced-body {
  display: grid;
  gap: 1.15rem;
  padding: 1rem 1.05rem;
  border-top: 1px solid var(--line);
  background: var(--paper);
}
.adv-block {
  display: grid;
  gap: .5rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--line);
}
.adv-block h4 { margin: 0; font-size: var(--text-base); font-weight: 700; }
.adv-service-checks { display: grid; gap: .45rem; }
.tag-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: .75rem; }
.account-presets { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .35rem; }
.account-table-wrap { overflow-x: auto; margin-top: .35rem; }
.account-table { width: 100%; border-collapse: collapse; }
.account-table th, .account-table td {
  padding: .32rem .5rem;
  border-top: 1px solid var(--line);
  text-align: start;
  vertical-align: middle;
}
.account-table thead th { border-top: 0; color: var(--muted); font-size: var(--text-xs); font-weight: 600; }
.account-table tbody th { font-weight: 600; white-space: nowrap; width: 12rem; }
.account-input {
  width: 100%;
  min-width: 9rem;
  max-width: 14rem;
  padding: .3rem .75rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
  background: var(--paper);
  color: var(--ink);
}
.account-help { color: var(--muted); font-size: var(--text-xs); }

.preview-accordion {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}
.preview-summary {
  padding: .6rem .85rem;
  font-weight: 600;
  cursor: pointer;
}
.preview-body {
  padding: .85rem;
  border-top: 1px solid var(--line);
  background: var(--paper);
}
.save-bar-bottom {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: .75rem;
  margin-top: 1rem;
  padding-top: .85rem;
  border-top: 1px solid var(--line);
}
.pipeline-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .65rem 1rem;
  padding-top: .35rem;
}
</style>
