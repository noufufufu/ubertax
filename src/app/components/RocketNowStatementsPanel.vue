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
import { useYearContext } from '../composables/useYearContext.ts'
import { getServiceWorkflow } from '../storage/workflowStorage.ts'

const props = withDefaults(defineProps<{
  year: number
  month?: CalendarMonth | null
}>(), {
  month: null,
})

const { store, activeData, workflow } = useYearContext(() => props.year)

const statements = computed<RocketNowStatement[]>(
  () => activeData.value?.services.rocketnow?.rocketNowStatements ?? [],
)

const editingId = ref<string | null>(null)
const formError = ref('')
const statusMessage = ref('')
const pasteText = ref('')
const pasteErrors = ref<string[]>([])
const copiedPrompt = ref(false)
const confirmClear = ref(false)
const entryFormOpen = ref(false)
const bulkImportOpen = ref(false)

const aiPromptText = [
  '[添付画像]から[週ごとの売上記録]を抽出し、このページの RocketNow 支払明細書フォームの入力項目に合わせて、ヘッダ行付きの CSV（コードブロック形式）で出力してください。',
  '※ 日付は YYYY-MM-DD 形式、売上はカンマなしの半角数字にしてください。',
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
    confirmClear.value = false
  },
)

const previewEndDate = computed(() => (
  isValidIsoDate(form.startDate) ? estimateRocketNowEndDate(form.startDate) : ''
))
const previewPayoutDate = computed(() => (
  previewEndDate.value ? estimateRocketNowPayoutDate(previewEndDate.value) : ''
))

const serviceWorkflow = computed(() => getServiceWorkflow(workflow.value, 'rocketnow'))

const monthTiles = computed(() => {
  const counts = new Map<number, number>()
  for (const stmt of statements.value) {
    const m = monthOfRocketNowStatement(stmt)
    if (m !== null) counts.set(m, (counts.get(m) ?? 0) + 1)
  }
  return calendarMonths.map((month) => {
    const count = counts.get(month) ?? 0
    const inactive = count === 0 && Boolean(serviceWorkflow.value?.inactiveMonths[month])
    return { month, count, inactive }
  })
})

function toggleMonthInactive(month: CalendarMonth, currentlyInactive: boolean): void {
  store.setMonthInactive(props.year, month, !currentlyInactive, 'rocketnow')
}

const hasMissingMonths = computed(() =>
  monthTiles.value.some(t => t.count === 0 && !t.inactive),
)

function markMissingMonthsInactive(): void {
  store.markMissingPeriodsInactive(props.year, 'rocketnow')
  statusMessage.value = '未入力の月をすべて「稼働なし」として記録しました。'
}

const totalAmount = computed(() => statements.value.reduce((sum, s) => sum + s.amount, 0))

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
  if (wasEditing) entryFormOpen.value = false
  statusMessage.value = wasEditing ? '明細を更新しました。' : '明細を登録しました。'
}

function startEdit(stmt: RocketNowStatement): void {
  editingId.value = stmt.id
  form.startDate = stmt.startDate
  form.amount = String(stmt.amount)
  formError.value = ''
  statusMessage.value = ''
  entryFormOpen.value = true
}

function cancelEdit(): void {
  resetForm()
  entryFormOpen.value = false
}

function deleteEntry(id: string): void {
  const next = statements.value.filter(s => s.id !== id)
  store.saveRocketNowStatements(props.year, next)
  if (editingId.value === id) resetForm()
  statusMessage.value = '明細を削除しました。'
}

function clearAll(): void {
  store.saveRocketNowStatements(props.year, [])
  resetForm()
  confirmClear.value = false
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
  bulkImportOpen.value = false
  statusMessage.value = `${parsed.rows.length} 週分（¥${formatMoney(addedSum)}）を追記しました。`
}

function onEntryFormToggle(event: Event): void {
  entryFormOpen.value = (event.target as HTMLDetailsElement).open
}

function onBulkImportToggle(event: Event): void {
  bulkImportOpen.value = (event.target as HTMLDetailsElement).open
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
  <section class="detail-layout rn-layout" aria-labelledby="section-heading">
    <div class="detail-panel rn-panel">
      <header class="panel-header">
        <div>
          <h2 class="panel-title">RocketNow 支払明細書（週次一覧）</h2>
          <p class="panel-note">
            支払明細書の各週について、<strong>開始日（週の始まり）</strong>と<strong>売上（総支払額・10%税込）</strong>を入力してください。終了日（+6日）と支払日（+9日）は自動で計算されます。
          </p>
        </div>
        <div class="header-actions">
          <button
            v-if="statements.length > 0 && !confirmClear"
            type="button"
            class="mini-button danger"
            @click="confirmClear = true"
          >
            中身を空にする
          </button>
          <div v-else-if="confirmClear" class="confirm-inline">
            <span class="confirm-label">全 {{ statements.length }} 件を削除？</span>
            <button type="button" class="mini-button danger" @click="clearAll">削除する</button>
            <button type="button" class="mini-button" @click="confirmClear = false">キャンセル</button>
          </div>
        </div>
      </header>

      <div class="month-strip" aria-label="月別の稼働状況">
        <div class="month-strip-head">
          <span class="month-strip-label">月別の稼働状況（稼働なし月はクリックで切替）</span>
          <button
            v-if="hasMissingMonths"
            type="button"
            class="mini-button"
            @click="markMissingMonthsInactive"
          >
            未入力の月をまとめて「稼働なし」にする
          </button>
        </div>
        <div class="month-tiles">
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

      <div class="summary-bar">
        <div class="summary-metric">
          <span class="metric-label">登録週数</span>
          <strong class="metric-value">{{ statements.length }} 週</strong>
        </div>
        <div class="summary-metric">
          <span class="metric-label">売上合計</span>
          <strong class="metric-value">¥{{ formatMoney(totalAmount) }}</strong>
        </div>
      </div>

      <p v-if="statusMessage" class="status-text" role="status">✅ {{ statusMessage }}</p>

      <details
        class="collapsible-panel"
        :open="entryFormOpen"
        @toggle="onEntryFormToggle"
      >
        <summary class="collapsible-summary">
          {{ editingId ? '明細を編集' : '明細を1週分追加' }}
        </summary>
        <form
          name="rocketnow-statements"
          aria-label="RocketNow 支払明細書フォーム"
          class="entry-form-body"
          @submit.prevent="submitEntry"
        >
          <div class="form-grid">
            <label class="field">
              <span>日付 <small>*</small></span>
              <input
                v-model="form.startDate"
                name="日付"
                type="date"
                required
              >
              <small v-if="previewEndDate" class="field-hint">
                終了 {{ formatShortDate(previewEndDate) }} / 支払 {{ formatShortDate(previewPayoutDate) }}
              </small>
            </label>
            <label class="field">
              <span>売上 <small>*</small></span>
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
          </div>

          <div class="form-actions">
            <button type="submit" class="button">
              {{ editingId ? '変更を保存' : '明細に登録' }}
            </button>
            <button v-if="editingId" type="button" class="button button-secondary" @click="cancelEdit">
              キャンセル
            </button>
            <p v-if="formError" class="error-text" role="alert">{{ formError }}</p>
          </div>
        </form>
      </details>

      <details
        class="collapsible-panel"
        :open="bulkImportOpen"
        @toggle="onBulkImportToggle"
      >
        <summary class="collapsible-summary">
          CSV / タブ区切りで一括追記
        </summary>
        <div class="bulk-import-body">
          <p class="panel-note">
            ヘッダ行付きの CSV やスプレッドシートからのタブ区切りテキストを貼り付けて追記できます（列順はヘッダ名から自動認識します）。
          </p>
          <div class="prompt-box">
            <div class="prompt-head">
              <strong class="prompt-title">サイドバーAI（Chrome「Geminiに聞く」・Edge「Copilotチャット」）向け指示例</strong>
              <button type="button" class="mini-button" @click="copyAiPrompt">
                {{ copiedPrompt ? '✅ コピー済み' : 'コピー' }}
              </button>
            </div>
            <pre class="prompt-text">{{ aiPromptText }}</pre>
          </div>
          <textarea
            v-model="pasteText"
            class="paste-area"
            rows="5"
            placeholder="CSV またはタブ区切りテキストを貼り付け"
          />
          <div class="form-actions">
            <button
              type="button"
              class="button button-secondary"
              :disabled="!pasteText.trim()"
              @click="appendFromText"
            >
              一覧に追記
            </button>
          </div>
          <ul v-if="pasteErrors.length > 0" class="paste-error-list" role="alert">
            <li v-for="(err, idx) in pasteErrors" :key="idx">{{ err }}</li>
          </ul>
        </div>
      </details>

      <div v-if="statements.length === 0" class="empty-box">
        まだ明細は登録されていません。上のフォームから入力するか、CSV / タブ区切りで一括追記してください。
      </div>

      <div v-else class="table-wrap">
        <table class="rn-table">
          <thead>
            <tr>
              <th scope="col">開始日（週の始まり）</th>
              <th scope="col">期間 / 支払日</th>
              <th scope="col" class="col-amount">売上（税込）</th>
              <th scope="col" class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="stmt in statements"
              :key="stmt.id"
              :class="{ 'is-editing': editingId === stmt.id }"
            >
              <td class="col-date">{{ stmt.startDate }}</td>
              <td class="derived-dates">
                〜 {{ formatShortDate(stmt.endDate) }}（支払 {{ formatShortDate(stmt.payoutDate) }}）
              </td>
              <td class="col-amount">¥{{ formatMoney(stmt.amount) }}</td>
              <td class="col-actions">
                <div class="row-actions">
                  <button type="button" class="mini-button" @click="startEdit(stmt)">編集</button>
                  <button type="button" class="mini-button danger" @click="deleteEntry(stmt.id)">削除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rn-layout {
  overflow: auto;
  overscroll-behavior: contain;
  padding: clamp(.75rem, 2vw, 1.25rem);
}
.rn-panel { display: grid; gap: 1rem; }
.header-actions { display: flex; align-items: center; gap: .5rem; }
.confirm-inline { display: flex; align-items: center; gap: .4rem; flex-wrap: wrap; }
.confirm-label { font-size: var(--text-xs); color: var(--danger); font-weight: 600; }

.month-strip { display: grid; gap: .4rem; }
.month-strip-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .4rem .75rem;
}
.month-strip-label { font-size: var(--text-xs); color: var(--muted); }
.month-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(4.2rem, 1fr)); gap: .35rem; }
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

.summary-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1rem 1.5rem;
  padding: .75rem 1rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper-subtle, var(--paper));
}
.summary-metric { display: grid; gap: .15rem; }
.metric-label { font-size: var(--text-xs); color: var(--muted); }
.metric-value { font-size: 1.05rem; }

.collapsible-panel {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  padding: .65rem .9rem;
  background: var(--paper);
}
.collapsible-summary { cursor: pointer; font-weight: 600; font-size: var(--text-sm); }
.entry-form-body {
  display: grid;
  gap: .75rem;
  margin-top: .75rem;
}
.form-grid {
  display: grid;
  align-items: start;
  gap: .65rem .75rem;
  grid-template-columns: repeat(2, minmax(0, 14rem));
}
.field { display: grid; align-content: start; gap: .25rem; font-size: var(--text-xs); color: var(--muted); }
.field small { color: var(--danger); }
.field .field-hint { color: var(--muted); font-size: var(--text-xs); }
.field input {
  width: 100%;
  box-sizing: border-box;
  padding: .42rem .55rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--text-sm);
}
.form-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
.status-text { margin: 0; color: var(--accent-dark); font-size: var(--text-xs); font-weight: 600; }
.error-text { margin: 0; color: var(--danger); font-size: var(--text-xs); font-weight: 600; }

.bulk-import-body { display: grid; gap: .65rem; margin-top: .7rem; }
.prompt-box {
  display: grid;
  gap: .35rem;
  padding: .6rem .75rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface, var(--paper));
}
.prompt-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
}
.prompt-title { font-size: var(--text-xs); color: var(--muted); }
.prompt-text {
  margin: 0;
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
  border: 1px solid var(--line);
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

.empty-box {
  padding: 1.5rem 1rem;
  text-align: center;
  border: 1px dashed var(--line);
  border-radius: var(--radius-control);
  color: var(--muted);
  font-size: var(--text-sm);
}

.table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: var(--radius-control); }
.rn-table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
.rn-table th,
.rn-table td {
  padding: .5rem .65rem;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: middle;
}
.rn-table th { background: var(--surface, var(--paper)); font-size: var(--text-xs); color: var(--muted); }
.rn-table tr:last-child td { border-bottom: none; }
.rn-table tr.is-editing { background: color-mix(in srgb, var(--accent) 8%, transparent); }
.col-date { white-space: nowrap; }
.derived-dates { font-size: var(--text-xs); color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.col-amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.col-actions { width: 1%; white-space: nowrap; }
.row-actions { display: flex; gap: .35rem; }
.danger-button { color: var(--danger); }

@media (max-width: 720px) {
  .form-grid { grid-template-columns: 1fr; }
}
</style>
