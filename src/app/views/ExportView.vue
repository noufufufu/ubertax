<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { accounts as defaultAccounts } from '../../domain/ledger/index.ts'
import { exportFormats, type ExportFormatId } from '../../export/index.ts'
import SoftwareExportPanel from '../components/export/SoftwareExportPanel.vue'
import { useYearContext } from '../composables/useYearContext.ts'
import { initialYearExportSettings } from '../storage/exportStorage.ts'

const props = defineProps<{
  year: number
  initialFormat?: ExportFormatId
}>()

const route = useRoute()
const router = useRouter()
const { store, commonLedgerSettings, bankSettings } = useYearContext(() => props.year)

const savedFormat = computed<ExportFormatId>(() =>
  store.ensureExportSettings(props.year).selectedFormat ?? 'yayoi',
)

const selectedFormat = ref<ExportFormatId>(props.initialFormat ?? savedFormat.value)

watch(
  () => [props.year, props.initialFormat] as const,
  ([, nextFmt]) => {
    selectedFormat.value = nextFmt ?? savedFormat.value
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
        <span class="format-bar-note">利用中のソフトを選ぶと下の書式・検証が切り替わります</span>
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
          <small>{{ fmt.encoding === 'shift-jis' ? 'Shift-JIS' : 'UTF-8 BOM' }}</small>
        </button>
      </div>
    </section>

    <!-- 銀行連携明細の消込ワンポイントガイド -->
    <aside class="callout warning bank-guide-callout" aria-label="会計ソフト側での銀行明細消込ガイド">
      <div class="bank-guide-body">
        <strong>重要：CSV インポート後の会計ソフト側での銀行明細処理について</strong>
        <p>
          CSV インポート後、会計ソフトの銀行口座連携で入ってきた振込明細は、勘定科目を
          <strong>『{{ depositAccountName }}』</strong>
          （返還送金は <strong>『{{ returnAccountName }}』</strong>）にして登録してください。
          <strong>「売上」にすると二重計上になります。</strong>
        </p>
      </div>
      <RouterLink class="mini-button" :to="{ name: 'settings', params: { year } }">
        2. 記帳ルールで変更
      </RouterLink>
    </aside>

    <!-- メインの書き出しパネル -->
    <SoftwareExportPanel :year="year" :format="selectedFormat" class="main-frame" />

    <!-- 下部パイプラインフッター -->
    <footer class="pipeline-footer">
      <RouterLink class="button button-secondary" :to="{ name: 'review', params: { year } }">
        ← 3. 残高・銀行確認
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
.format-pill small {
  font-size: var(--text-2xs);
  color: var(--muted);
}
.bank-guide-callout {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .65rem 1rem;
  border-color: color-mix(in srgb, var(--warning-text) 35%, var(--line));
}
.bank-guide-body {
  flex: 1 1 24rem;
  display: grid;
  gap: .2rem;
}
.bank-guide-body p {
  margin: 0;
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
