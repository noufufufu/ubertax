<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { accounts as defaultAccounts } from '../../domain/ledger/index.ts'
import { exportFormats, getExportFormat, type ExportFormatId } from '../../export/index.ts'
import BankReconciliationPanel from '../components/export/BankReconciliationPanel.vue'
import SoftwareExportPanel, { type ExportCompletedPayload } from '../components/export/SoftwareExportPanel.vue'
import { useYearContext } from '../composables/useYearContext.ts'
import { initialYearExportSettings } from '../storage/exportStorage.ts'

const props = withDefaults(defineProps<{
  year: number
  initialFormat?: ExportFormatId
  openBank?: boolean
}>(), {
  initialFormat: undefined,
  openBank: false,
})

const route = useRoute()
const router = useRouter()
const { store, commonLedgerSettings, bankSettings } = useYearContext(() => props.year)
const useIntermediate = computed(() => bankSettings.value.useIntermediateAccount)

const savedFormat = computed<ExportFormatId>(() =>
  store.ensureExportSettings(props.year).selectedFormat ?? 'yayoi',
)

const selectedFormat = ref<ExportFormatId>(props.initialFormat ?? savedFormat.value)
const activeFormat = computed(() => getExportFormat(selectedFormat.value))

const step2El = ref<HTMLElement | null>(null)
const lastExport = shallowRef<ExportCompletedPayload | null>(null)

watch(
  () => [props.year, props.initialFormat] as const,
  ([, nextFmt]) => {
    selectedFormat.value = nextFmt ?? savedFormat.value
  },
)

watch(
  () => [props.year, selectedFormat.value] as const,
  () => {
    lastExport.value = null
  },
)

function selectFormat(id: ExportFormatId): void {
  selectedFormat.value = id
  const nextSettings = initialYearExportSettings(store.ensureExportSettings(props.year))
  nextSettings.selectedFormat = id
  if (!nextSettings.enabledFormats.includes(id)) {
    nextSettings.enabledFormats = [...nextSettings.enabledFormats, id]
  }
  store.updateExportSettings(props.year, nextSettings)
  void router.replace({ name: 'export', params: { year: props.year }, query: { ...route.query, format: id } })
}

function onExported(payload: ExportCompletedPayload): void {
  lastExport.value = payload
  if (!payload.hasWarnings) {
    void nextTick(() => {
      const reduce = typeof window !== 'undefined'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      step2El.value?.scrollIntoView({
        behavior: reduce ? 'auto' : 'smooth',
        block: 'start',
      })
    })
  }
}

const intermediateAccountName = computed(
  () => commonLedgerSettings.value.accountNames.bankTransit?.trim() || defaultAccounts.bankTransit.name,
)

const depositAccountName = computed(() => {
  if (bankSettings.value.useIntermediateAccount) {
    return commonLedgerSettings.value.accountNames.bankTransit?.trim() || defaultAccounts.bankTransit.name
  }
  return commonLedgerSettings.value.accountNames.receivable?.trim() || defaultAccounts.receivable.name
})

const returnAccountName = computed(() => {
  if (bankSettings.value.useIntermediateAccount) {
    return commonLedgerSettings.value.accountNames.bankReturnTransit?.trim() || defaultAccounts.bankReturnTransit.name
  }
  return commonLedgerSettings.value.accountNames.depositsHeld?.trim() || defaultAccounts.depositsHeld.name
})
</script>

<template>
  <section class="detail-layout export-layout" aria-labelledby="section-heading">
    <!-- 連携会計ソフト選択バー -->
    <section class="detail-panel format-bar" aria-label="連携する会計ソフトの選択">
      <div class="format-bar-head">
        <h2 class="panel-title">連携する会計ソフトを選択</h2>
        <span class="format-bar-note">利用中のソフトを選ぶと書式・手順が切り替わります</span>
      </div>
      <div class="format-pills" role="tablist" aria-label="会計ソフト一覧">
        <button
          v-for="fmt in exportFormats"
          :key="fmt.id"
          type="button"
          role="tab"
          class="format-pill"
          :class="{ active: selectedFormat === fmt.id }"
          :aria-selected="selectedFormat === fmt.id"
          @click="selectFormat(fmt.id)"
        >
          <strong>{{ fmt.label }}</strong>
        </button>
      </div>
    </section>

    <!-- Step 1: CSV を書き出してダウンロード -->
    <section
      class="detail-panel step-card"
      :class="{
        'main-frame': !lastExport,
        'is-done': Boolean(lastExport),
      }"
      aria-label="手順1: CSV の書き出しとダウンロード"
    >
      <header class="step-card-head">
        <div class="step-card-title">
          <span class="step-num" :class="{ done: Boolean(lastExport) }" aria-hidden="true">
            {{ lastExport ? '✓' : '1' }}
          </span>
          <div>
            <h2 class="panel-title">{{ activeFormat.label }} 向け CSV を書き出してダウンロード</h2>
            <p class="step-sub-meta">
              形式：{{ activeFormat.formatDescription }} ／
              中間仕訳：{{ useIntermediate ? `使用（${intermediateAccountName}）` : '使用しない' }}
            </p>
          </div>
        </div>
      </header>

      <div class="step1-body">
        <SoftwareExportPanel
          embedded
          :year="year"
          :format="selectedFormat"
          @exported="onExported"
        />
      </div>
    </section>

    <!-- Step 2: 会計ソフトへインポート -->
    <section
      ref="step2El"
      class="detail-panel step-card"
      :class="{ 'main-frame': Boolean(lastExport) }"
      aria-label="手順2: 会計ソフトへのインポート"
    >
      <div class="step-card-head">
        <div class="step-card-title">
          <span class="step-num is-primary" aria-hidden="true">2</span>
          <div>
            <h2 class="panel-title">書き出した CSV を {{ activeFormat.label }} へインポートする</h2>
            <p class="step-sub-meta">使用する形式：{{ activeFormat.formatDescription }}</p>
          </div>
        </div>
        <a
          class="mini-button primary"
          :href="activeFormat.docsUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ activeFormat.label }} のインポート手順（公式ガイド） ↗
        </a>
      </div>
    </section>

    <!-- Step 3: 銀行口座連携の振込明細を登録（照合・消込表インライン） -->
    <section class="detail-panel step-card is-warning-card" aria-label="手順3: 銀行口座連携の振込明細処理">
      <div class="step-card-head">
        <div class="step-card-title">
          <span class="step-num is-warning" aria-hidden="true">3</span>
          <div v-if="useIntermediate" class="step3-copy">
            <h2 class="panel-title">銀行口座連携の振込明細は『{{ depositAccountName }}』で登録する</h2>
            <p class="step-desc">
              中間仕訳を使う設定になっているため、CSV インポート後に会計ソフトの銀行口座連携で入ってきた振込明細は、勘定科目を一律
              <strong>『{{ depositAccountName }}』</strong>
              （返還送金は <strong>『{{ returnAccountName }}』</strong>）にして登録してください。
              <strong>「売上」にすると二重計上になります。</strong>
              会計ソフト側の残高が 0 円にならない場合のみ、照合表で 1 件ずつ確認できます。
            </p>
          </div>
          <div v-else class="step3-copy">
            <h2 class="panel-title">銀行口座連携の振込明細は「消込内訳表」を見ながら振り分けて登録する</h2>
            <p class="step-desc">
              中間仕訳を使わない設定になっているため、入出金によっては複数科目（売掛金・預り金・前払金等）への複合振替が必要です。
              下の消込内訳表で各回の相手科目内訳を確認しながら会計ソフトへ登録してください（<strong>「売上」にすると二重計上になります</strong>）。
            </p>
          </div>
        </div>
      </div>

      <div class="bank-inline-body">
        <BankReconciliationPanel :year="year" />
      </div>
    </section>

    <!-- 下部パイプラインフッター -->
    <footer class="pipeline-footer">
      <RouterLink class="button button-secondary" :to="{ name: 'review', params: { year } }">
        ← 3. 残高確認
      </RouterLink>
    </footer>
  </section>
</template>

<style scoped>
.export-layout {
  display: grid;
  align-content: start;
  gap: .9rem;
}
.format-bar {
  display: grid;
  gap: .7rem;
}
.format-bar-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: .3rem .75rem;
}
.format-bar-note {
  font-size: var(--text-xs);
  color: var(--muted);
}
.format-pills {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11.5rem, 1fr));
  gap: .5rem;
}
.format-pill {
  display: grid;
  justify-items: start;
  gap: .15rem;
  padding: .65rem .85rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
  color: var(--ink);
  text-align: start;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.format-pill:hover {
  border-color: var(--control-border);
  background: var(--surface-subtle);
}
.format-pill.active {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
  background: var(--accent-soft);
  color: var(--ink);
}

.step-card {
  display: grid;
  gap: .85rem;
  min-width: 0;
  scroll-margin-top: .5rem;
}
.step-card.is-done {
  border-color: color-mix(in srgb, var(--accent) 35%, var(--line));
}
.step-card.is-warning-card {
  border-color: var(--warning-border);
  background: var(--warning-bg);
}
.step-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: .65rem 1rem;
}
.step-card-title {
  flex: 1 1 22rem;
  display: flex;
  align-items: flex-start;
  gap: .65rem;
}
.step-num {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 1.6rem;
  block-size: 1.6rem;
  border-radius: var(--radius-pill);
  background: var(--surface-subtle);
  border: 1px solid var(--control-border);
  color: var(--ink);
  font-size: var(--text-xs);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.step-num.done,
.step-num.is-primary {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--on-accent);
}
.step-num.is-warning {
  border-color: var(--warning-border);
  background: var(--paper);
  color: var(--warning-text);
}
.step-sub-meta {
  margin: .2rem 0 0;
  font-size: var(--text-xs);
  color: var(--muted);
}
.step3-copy {
  display: grid;
  gap: .25rem;
}
.step-desc {
  margin: 0;
  line-height: 1.55;
  color: var(--warning-text);
}
.step1-body {
  padding-top: .75rem;
  border-top: 1px solid var(--line);
}
.bank-inline-body {
  min-width: 0;
  padding: .85rem .95rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
}
.pipeline-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-start;
  gap: .65rem 1rem;
  padding-top: .35rem;
}
</style>
