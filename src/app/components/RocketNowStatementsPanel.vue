<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import {
  buildRocketNowPeriodKey,
  estimateRocketNowEndDate,
  estimateRocketNowPayoutDate,
  isValidIsoDate,
  monthOfRocketNowStatement,
  parseRocketNowText,
  type RocketNowStatement,
} from '../../domain/rocketnow/index.ts'
import { formatMoney } from '../../util/formatters.ts'
import { calendarMonths, type CalendarMonth } from '../../util/periods.ts'
import { useActiveYearData } from '../composables/useActiveYearData.ts'
import { useConfirmDialog } from '../composables/useConfirmDialog.ts'
import { useViewingMonth } from '../composables/useViewingMonth.ts'
import { getServiceWorkflow } from '../storage/workflowStorage.ts'
import { useYearsStore } from '../stores/years.ts'
import { analyzeMonthsWorkflow } from '../workflow/summary.ts'
import ImportGuideBar from './ImportGuideBar.vue'
import type { PeriodTabCounts } from './PeriodTabs.vue'
import RecordsPanelShell from './RecordsPanelShell.vue'

const props = withDefaults(defineProps<{
  year: number
  month?: CalendarMonth | null
}>(), {
  month: null,
})

const store = useYearsStore()
const { confirm } = useConfirmDialog()
const { loading, loadFailed, rocketNowStatements: statements } = useActiveYearData(() => props.year, () => 'rocketnow')
const { rangeLabel, selectMonth } = useViewingMonth(() => props.month)

const editingId = ref<string | null>(null)
const formError = ref('')
const statusMessage = ref('')
const pasteText = ref('')
const pasteErrors = ref<string[]>([])
const copiedPrompt = ref(false)
const manualFormOpen = ref(true)

const aiPromptText = [
  '添付した RocketNow 支払明細書の画像から週ごとの売上記録を抽出し、以下のヘッダ行付き CSV（コードブロック形式）で出力してください。',
  '日付,売上',
  '※「日付」は各精算期間の開始日（YYYY-MM-DD 形式）、「売上」は総支払額（10%税込・カンマなしの半角数字）にしてください。',
].join('\n')

function defaultStartDate(year: number, month: CalendarMonth | null): string {
  const mm = String(month ?? 1).padStart(2, '0')
  return `${year}-${mm}-01`
}

const form = reactive({
  startDate: defaultStartDate(props.year, props.month),
  amount: '',
})

function resetForm(): void {
  editingId.value = null
  formError.value = ''
  form.startDate = defaultStartDate(props.year, props.month)
  form.amount = ''
}

watch(
  () => props.year,
  () => {
    resetForm()
    statusMessage.value = ''
    pasteErrors.value = []
  },
)

const previewEndDate = computed(() => (
  isValidIsoDate(form.startDate) ? estimateRocketNowEndDate(form.startDate) : ''
))
const previewPayoutDate = computed(() => (
  previewEndDate.value ? estimateRocketNowPayoutDate(previewEndDate.value) : ''
))

const serviceWorkflow = computed(() => getServiceWorkflow(store.workflowStates[props.year], 'rocketnow'))
const monthsStatus = computed(() =>
  analyzeMonthsWorkflow(props.year, serviceWorkflow.value, undefined, 'rocketnow', undefined, statements.value),
)
const importedMonthsCount = computed(
  () => monthsStatus.value.filter(m => m.importStatus === 'imported').length,
)
const inactiveMonthsCount = computed(
  () => monthsStatus.value.filter(m => m.importStatus === 'inactive').length,
)
const missingMonthsCount = computed(
  () => monthsStatus.value.filter(m => m.importStatus === 'missing').length,
)

const visibleStatements = computed(() =>
  props.month === null
    ? statements.value
    : statements.value.filter(s => monthOfRocketNowStatement(s) === props.month),
)

const tabCounts = computed<PeriodTabCounts>(() => {
  const counts: PeriodTabCounts = { annual: statements.value.length }
  for (const m of calendarMonths) counts[m] = 0
  for (const s of statements.value) {
    const m = monthOfRocketNowStatement(s) as CalendarMonth | null
    if (m && m >= 1 && m <= 12) counts[m] = (counts[m] ?? 0) + 1
  }
  return counts
})

const monthTiles = computed(() =>
  monthsStatus.value.map(m => ({
    month: m.month,
    count: m.recordCount,
    inactive: m.inactive,
  })),
)

function toggleMonthInactive(month: CalendarMonth, currentlyInactive: boolean): void {
  store.setMonthInactive(props.year, month, !currentlyInactive, 'rocketnow')
}

const viewingMonthInactive = computed(() =>
  props.month !== null && Boolean(serviceWorkflow.value?.inactiveMonths[props.month]),
)

function toggleViewingMonthInactive(event: Event): void {
  if (props.month === null) return
  const checked = (event.target as HTMLInputElement).checked
  store.setMonthInactive(props.year, props.month, checked, 'rocketnow')
}

const hasMissingMonths = computed(() =>
  monthTiles.value.some(t => t.count === 0 && !t.inactive),
)

function markMissingMonthsInactive(): void {
  store.markMissingPeriodsInactive(props.year, 'rocketnow')
  statusMessage.value = '未入力の月をすべて「稼働なし」として記録しました。'
}

const totalAmount = computed(() => statements.value.reduce((sum, s) => sum + s.amount, 0))
const visibleTotalAmount = computed(() => visibleStatements.value.reduce((sum, s) => sum + s.amount, 0))

function formatShortDate(iso: string): string {
  if (!isValidIsoDate(iso)) return '—'
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`
}

function buildUniqueId(baseKey: string, existing: readonly RocketNowStatement[], skipId?: string | null): string {
  const used = new Set(existing.filter(s => s.id !== skipId).map(s => s.id))
  if (!used.has(baseKey)) return baseKey
  let seq = 2
  while (used.has(`${baseKey}#${seq}`)) seq += 1
  return `${baseKey}#${seq}`
}

function submitEntry(): void {
  formError.value = ''
  statusMessage.value = ''
  const startDate = form.startDate.trim()
  if (!isValidIsoDate(startDate)) {
    formError.value = '開始日（週の始まり）を正しく入力してください。'
    return
  }
  const endDate = estimateRocketNowEndDate(startDate)
  const payoutDate = estimateRocketNowPayoutDate(endDate)
  if (Number(endDate.slice(0, 4)) !== props.year) {
    formError.value = `締め日（${endDate}）が ${props.year}年外になっています。開始日を確認してください。`
    return
  }
  const amountNum = Number(String(form.amount).replace(/[,円¥\s]/g, ''))
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    formError.value = '売上（1円以上の整数）を入力してください。'
    return
  }

  const baseKey = buildRocketNowPeriodKey(startDate, endDate)
  const id = editingId.value ?? buildUniqueId(baseKey, statements.value)
  const entry: RocketNowStatement = {
    id,
    startDate,
    endDate,
    detail: '配達',
    payoutDate,
    deliveryCount: null,
    amount: Math.round(amountNum),
  }

  const next = editingId.value
    ? statements.value.map(s => (s.id === editingId.value ? entry : s))
    : [...statements.value, entry]

  store.saveRocketNowStatements(props.year, next)
  const wasEditing = Boolean(editingId.value)
  resetForm()
  statusMessage.value = wasEditing ? '明細を更新しました。' : '明細を登録しました。'
}

function startEdit(stmt: RocketNowStatement): void {
  editingId.value = stmt.id
  form.startDate = stmt.startDate
  form.amount = String(stmt.amount)
  formError.value = ''
  statusMessage.value = ''
  manualFormOpen.value = true
}

function cancelEdit(): void {
  resetForm()
}

async function deleteEntry(stmt: RocketNowStatement): Promise<void> {
  const ok = await confirm({
    title: '明細の削除',
    message: `${stmt.startDate} 〜 ${formatShortDate(stmt.endDate)}（¥${formatMoney(stmt.amount)}）の明細を削除します。よろしいですか？`,
    confirmLabel: '削除する',
    tone: 'danger',
  })
  if (!ok) return
  const next = statements.value.filter(s => s.id !== stmt.id)
  store.saveRocketNowStatements(props.year, next)
  if (editingId.value === stmt.id) {
    resetForm()
  }
  statusMessage.value = '明細を削除しました。'
}

async function clearAll(): Promise<void> {
  if (statements.value.length === 0) return
  const ok = await confirm({
    title: '明細をすべて削除',
    message: `登録済みの RocketNow 明細（全 ${statements.value.length} 件）をすべて削除します。よろしいですか？`,
    confirmLabel: 'すべて削除する',
    tone: 'danger',
  })
  if (!ok) return
  store.saveRocketNowStatements(props.year, [])
  resetForm()
  statusMessage.value = '明細をすべて削除しました。'
}

function appendFromText(): void {
  pasteErrors.value = []
  statusMessage.value = ''
  const parsed = parseRocketNowText(pasteText.value)
  if (parsed.errors.length > 0) {
    pasteErrors.value = parsed.errors
    return
  }

  const outOfYear: string[] = []
  parsed.rows.forEach((item, idx) => {
    if (Number(item.endDate.slice(0, 4)) !== props.year) {
      outOfYear.push(`${idx + 1}件目: 締め日（${item.endDate}）が ${props.year}年外です`)
    }
  })
  if (outOfYear.length > 0) {
    pasteErrors.value = outOfYear
    return
  }

  const next = [...statements.value]
  let addedSum = 0
  for (const item of parsed.rows) {
    const baseKey = buildRocketNowPeriodKey(item.startDate, item.endDate)
    const id = buildUniqueId(baseKey, next)
    next.push({
      id,
      startDate: item.startDate,
      endDate: item.endDate,
      detail: item.detail,
      payoutDate: item.payoutDate,
      deliveryCount: item.deliveryCount,
      amount: item.amount,
    })
    addedSum += item.amount
  }

  store.saveRocketNowStatements(props.year, next)
  pasteText.value = ''
  statusMessage.value = `${parsed.rows.length} 週分（¥${formatMoney(addedSum)}）を追記しました。`
}

function onManualFormToggle(event: Event): void {
  manualFormOpen.value = (event.target as HTMLDetailsElement).open
}

async function copyAiPrompt(): Promise<void> {
  try {
    await navigator.clipboard.writeText(aiPromptText)
    copiedPrompt.value = true
    setTimeout(() => {
      copiedPrompt.value = false
    }, 2000)
  } catch {
    // クリップボード非対応環境は無視
  }
}
</script>

<template>
  <RecordsPanelShell
    status-drawer-id="rocketnow-import-status-drawer"
    :imported-months-count="importedMonthsCount"
    :inactive-months-count="inactiveMonthsCount"
    :missing-months-count="missingMonthsCount"
    :month="month"
    :tab-counts="tabCounts"
    :loading="loading"
    :load-failed="loadFailed"
    :empty="visibleStatements.length === 0"
    loading-text="支払明細書を読み込み中…"
    load-failed-text="支払明細書を読み込めませんでした。"
    @select-month="selectMonth"
  >
    <template #extra-badges>
      <span class="status-pill muted">売上合計 ¥{{ formatMoney(totalAmount) }}</span>
      <button
        v-if="statements.length > 0"
        type="button"
        class="tiny-button clear-all-btn"
        @click="clearAll"
      >
        すべて削除
      </button>
    </template>

    <template #import>
      <div class="import-panel">
        <ImportGuideBar kind="rocketnow-manual" />

        <!-- メイン：一括取り込み（左：AI 変換準備 ／ 右：貼り付けて追記） -->
        <div class="rn-bulk-grid">
          <section class="rn-step-card" aria-label="Step 1: 明細書から CSV を用意">
            <div class="rn-step-head">
              <div class="rn-step-title-wrap">
                <span class="rn-step-num" aria-hidden="true">1</span>
                <strong>明細書から CSV を用意（AI 変換）</strong>
              </div>
            </div>
            <p class="rn-step-note">
              サイドバー AI（Chrome「Geminiに聞く」・Edge「Copilotチャット」等）に明細書画像を添付して下の指示を送ると CSV を作成できます（WebMCP 対応環境では直接登録も可能）。
            </p>
            <div class="prompt-box">
              <div class="prompt-box-head">
                <span class="prompt-box-label">AI への指示例</span>
                <button type="button" class="tiny-button prompt-copy-btn" @click="copyAiPrompt">
                  {{ copiedPrompt ? '✅ コピー済み' : '指示をコピー' }}
                </button>
              </div>
              <pre class="prompt-text">{{ aiPromptText }}</pre>
            </div>
          </section>

          <section class="rn-step-card" aria-label="Step 2: CSV またはタブ区切りを貼り付けて追記">
            <div class="rn-step-head">
              <div class="rn-step-title-wrap">
                <span class="rn-step-num" aria-hidden="true">2</span>
                <strong>CSV / タブ区切りを貼り付けて追記</strong>
              </div>
            </div>
            <p class="rn-step-note">
              AI が出力した CSV やスプレッドシートのコピーを貼り付けてください（ヘッダ名から列順を自動認識）。
            </p>
            <textarea
              v-model="pasteText"
              class="paste-area"
              rows="5"
              placeholder="日付,売上&#10;2025-01-06,12400&#10;2025-01-13,7850"
            />
            <div class="entry-form-actions">
              <button
                type="button"
                class="button"
                :disabled="!pasteText.trim()"
                @click="appendFromText"
              >
                一覧に追記
              </button>
            </div>
            <ul v-if="pasteErrors.length > 0" class="paste-error-list" role="alert">
              <li v-for="(err, idx) in pasteErrors" :key="idx">{{ err }}</li>
            </ul>
          </section>
        </div>

        <!-- サブ：1週分の手入力（デフォルト折りたたみ・編集時は自動展開） -->
        <details
          class="collapsible-panel"
          :class="{ 'is-editing': editingId !== null }"
          :open="manualFormOpen"
          @toggle="onManualFormToggle"
        >
          <summary class="collapsible-summary">
            {{ editingId ? '選択中の明細を編集中' : '1週分を手入力で追加する（個別登録・修正用）' }}
          </summary>

          <form
            name="rocketnow-statements"
            aria-label="RocketNow 支払明細書フォーム"
            class="manual-form-body"
            @submit.prevent="submitEntry"
          >
            <p class="entry-form-note">
              開始日（週の始まり）と売上（総支払額・10%税込）を入力すると、終了日（+6日）と支払日（+9日）を自動計算します。
            </p>
            <div class="entry-form-row">
              <label class="inline-field">
                <span>日付 <small>*</small></span>
                <input
                  v-model="form.startDate"
                  name="日付"
                  type="date"
                  required
                >
              </label>
              <label class="inline-field">
                <span>売上（税込） <small>*</small></span>
                <input
                  v-model="form.amount"
                  name="売上"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="例: 12000"
                  required
                >
              </label>
              <div class="entry-form-actions">
                <button type="submit" class="button">
                  {{ editingId ? '変更を保存' : '明細に登録' }}
                </button>
                <button v-if="editingId" type="button" class="button button-secondary" @click="cancelEdit">
                  キャンセル
                </button>
              </div>
            </div>

            <p v-if="previewEndDate" class="field-hint">
              終了日: {{ formatShortDate(previewEndDate) }} ／ 支払日: {{ formatShortDate(previewPayoutDate) }}
            </p>
            <p v-if="formError" class="error-text" role="alert">{{ formError }}</p>
          </form>
        </details>

        <p v-if="statusMessage" class="import-msg ok" role="status">{{ statusMessage }}</p>
      </div>
    </template>

    <template #status>
      <div class="status-panel">
        <div v-if="hasMissingMonths" class="bulk-inactive-bar">
          <span class="bulk-inactive-note">稼働しなかった月が残っている場合は、クリックまたは一括で「稼働なし」にできます。</span>
          <button type="button" class="mini-button" @click="markMissingMonthsInactive">
            未入力の月をまとめて「稼働なし」にする
          </button>
        </div>

        <div class="month-tiles" aria-label="月別の稼働状況">
          <button
            v-for="tile in monthTiles"
            :key="tile.month"
            type="button"
            class="month-tile"
            :class="{
              'is-imported': tile.count > 0,
              'is-inactive': tile.inactive,
            }"
            :disabled="tile.count > 0"
            :title="tile.count > 0 ? `${tile.month}月: ${tile.count}件入力済み` : tile.inactive ? `${tile.month}月: 稼働なし（クリックで解除）` : `${tile.month}月: 未入力（クリックで稼働なしに設定）`"
            @click="toggleMonthInactive(tile.month, tile.inactive)"
          >
            <span>{{ tile.month }}月</span>
            <small>{{ tile.count > 0 ? `${tile.count}件` : tile.inactive ? '稼働なし' : '未' }}</small>
          </button>
        </div>
      </div>
    </template>

    <template #empty>
      <p v-if="month !== null && viewingMonthInactive" class="records-empty-text">
        {{ month }}月は「稼働なし」として記録されています。
      </p>
      <p v-else class="records-empty-text">
        {{ rangeLabel }}の RocketNow 支払明細書はまだ登録されていません。上の一括取り込み欄から貼り付けて登録できます。
      </p>
      <div v-if="month !== null" class="records-empty-actions">
        <label class="inactive-inline-check">
          <input type="checkbox" :checked="viewingMonthInactive" @change="toggleViewingMonthInactive">
          <span>{{ month }}月は稼働なし</span>
        </label>
      </div>
    </template>

    <div class="table-scroll" role="region" aria-label="RocketNow 支払明細書一覧" tabindex="0">
      <table class="rn-table sheet-table">
        <thead>
          <tr>
            <th scope="col">開始日（週の始まり）</th>
            <th scope="col">期間 / 支払日</th>
            <th scope="col" class="num">売上（税込）</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="stmt in visibleStatements"
            :key="stmt.id"
            :class="{ 'is-editing': editingId === stmt.id }"
          >
            <td class="col-date">{{ stmt.startDate }}</td>
            <td class="derived-dates">
              〜 {{ formatShortDate(stmt.endDate) }}（支払 {{ formatShortDate(stmt.payoutDate) }}）
            </td>
            <td class="num">¥{{ formatMoney(stmt.amount) }}</td>
            <td class="ops-cell">
              <button type="button" class="mini-button" @click="startEdit(stmt)">編集</button>
              <button type="button" class="mini-button danger" @click="deleteEntry(stmt)">削除</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer class="sheet-status" role="status">
      <span>表示範囲 {{ rangeLabel }}</span>
      <span v-if="!loading && !loadFailed">
        明細 {{ visibleStatements.length }}週（¥{{ formatMoney(visibleTotalAmount) }}）
      </span>
      <span>金額単位：円</span>
    </footer>
  </RecordsPanelShell>
</template>

<style scoped>
.clear-all-btn {
  color: var(--danger);
  border-color: var(--danger-border);
}
.clear-all-btn:hover {
  border-color: var(--danger);
  background: var(--danger-bg);
}

.rn-bulk-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .75rem;
  align-items: stretch;
}
@media (max-width: 52rem) {
  .rn-bulk-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.rn-step-card {
  display: grid;
  align-content: start;
  gap: .5rem;
  padding: .75rem .85rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}
.rn-step-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .4rem .6rem;
}
.rn-step-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: .45rem;
  font-size: var(--text-sm);
}
.rn-step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  inline-size: 1.35rem;
  block-size: 1.35rem;
  border-radius: var(--radius-pill);
  background: var(--accent);
  color: var(--on-accent);
  font-size: var(--text-xs);
  font-weight: 800;
  flex: none;
}
.rn-step-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  line-height: 1.45;
}
.prompt-box {
  border: 1px solid var(--control-border);
  border-radius: var(--radius-control);
  background: var(--paper);
  overflow: hidden;
}
.prompt-box-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
  padding: .3rem .6rem;
  border-bottom: 1px solid var(--line);
  background: var(--surface-subtle);
}
.prompt-box-label {
  font-size: var(--text-2xs);
  font-weight: 700;
  color: var(--muted);
}
.prompt-text {
  margin: 0;
  padding: .5rem .65rem;
  background: var(--paper);
  white-space: pre-wrap;
  font-family: inherit;
  font-size: var(--text-xs);
  color: var(--ink);
  line-height: 1.5;
}
.paste-area {
  width: 100%;
  box-sizing: border-box;
  padding: .55rem .65rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-control);
  background: var(--paper);
  color: var(--ink);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: var(--text-xs);
  line-height: 1.5;
  resize: vertical;
}
.paste-error-list {
  margin: 0;
  padding-left: 1.2rem;
  color: var(--danger);
  font-size: var(--text-xs);
  display: grid;
  gap: .2rem;
}

.collapsible-panel {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  padding: .55rem .85rem;
  background: var(--paper);
}
.collapsible-panel.is-editing {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.collapsible-summary {
  cursor: pointer;
  font-weight: 600;
  font-size: var(--text-xs);
  color: var(--ink-soft);
}
.manual-form-body {
  display: grid;
  gap: .55rem;
  margin-top: .65rem;
}
.entry-form-note {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
}
.entry-form-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: .55rem .85rem;
}
.inline-field {
  display: grid;
  gap: .2rem;
  font-size: var(--text-xs);
  color: var(--muted);
}
.inline-field small { color: var(--danger); }
.inline-field input {
  min-width: 10.5rem;
  padding: .38rem .6rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-control);
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}
.entry-form-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .45rem;
}
.field-hint {
  margin: 0;
  color: var(--muted);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
}
.error-text {
  margin: 0;
  color: var(--danger);
  font-size: var(--text-xs);
  font-weight: 600;
}

.month-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(4.5rem, 1fr));
  gap: .35rem;
}
.month-tile {
  display: grid;
  justify-items: center;
  padding: .3rem .25rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  color: var(--ink);
  font-size: var(--text-xs);
  cursor: pointer;
}
.month-tile small { font-size: var(--text-2xs); color: var(--muted); }
.month-tile.is-imported { border-color: var(--line); background: var(--ok-bg); cursor: default; }
.month-tile.is-imported small { color: var(--ok-text); font-weight: 600; }
.month-tile.is-inactive { background: var(--surface-subtle); color: var(--muted); }

.rn-table th,
.rn-table td {
  white-space: nowrap;
}
.rn-table tr.is-editing td { background: var(--accent-soft); }
.derived-dates { font-size: var(--text-xs); color: var(--muted); font-variant-numeric: tabular-nums; }
.ops-cell { display: flex; gap: .35rem; align-items: center; }
</style>
