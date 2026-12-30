<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  COMMON_CUSTOM_ACCOUNTS,
  createCustomJournalId,
  createCustomSheetId,
  createDefaultCustomSheet,
  normalizeCustomJournalEntry,
  parseCustomJournalText,
  validateCustomJournalEntry,
  type CustomJournalEntry,
  type CustomJournalSheet,
} from '../../domain/customJournal/index.ts'
import { formatMoney } from '../../util/formatters.ts'
import { useYearContext } from '../composables/useYearContext.ts'

const props = defineProps<{ year: number }>()

const route = useRoute()
const router = useRouter()
const { store, activeData } = useYearContext(() => props.year)

const allSheets = computed<CustomJournalSheet[]>(() => {
  const list = activeData.value?.customJournalSheets
  return list && list.length > 0 ? list : [createDefaultCustomSheet()]
})
const allEntries = computed<CustomJournalEntry[]>(() => activeData.value?.customJournalEntries ?? [])

const selectedSheetId = ref<string>(allSheets.value[0].id)
const sheetNameDraft = ref<string>('')
const editingId = ref<string | null>(null)
const formError = ref('')
const statusMessage = ref('')
const pasteText = ref('')
const pasteErrors = ref<string[]>([])
const copiedPrompt = ref(false)
const confirmAction = ref<'clear' | 'delete-sheet' | null>(null)
const entryFormOpen = ref(false)
const bulkImportOpen = ref(false)
const guideDialogRef = ref<HTMLDialogElement | null>(null)

function openGuideModal(): void {
  guideDialogRef.value?.showModal()
}

function closeGuideModal(): void {
  guideDialogRef.value?.close()
}

function onGuideDialogClick(event: MouseEvent): void {
  if (event.target === guideDialogRef.value) {
    closeGuideModal()
  }
}

const aiPromptText = [
  '[データソース]から[対象取引]を抽出し、このページの追加仕訳フォームの入力項目に合わせて、ヘッダ行付きの CSV（コードブロック形式）で出力してください。',
  '※ 日付は YYYY-MM-DD 形式、金額はカンマなしの半角数字にしてください。',
].join('\n')

function syncSelectedSheetFromRoute(): void {
  const q = typeof route.query.sheet === 'string' ? route.query.sheet : ''
  if (q && allSheets.value.some(s => s.id === q)) {
    selectedSheetId.value = q
    return
  }
  if (!allSheets.value.some(s => s.id === selectedSheetId.value)) {
    selectedSheetId.value = allSheets.value[0].id
  }
}

watch(
  [() => route.query.sheet, allSheets],
  () => {
    syncSelectedSheetFromRoute()
  },
  { immediate: true },
)

const activeSheet = computed<CustomJournalSheet>(
  () => allSheets.value.find(s => s.id === selectedSheetId.value) ?? allSheets.value[0],
)

watch(
  activeSheet,
  (sheet) => {
    sheetNameDraft.value = sheet.name
    confirmAction.value = null
  },
  { immediate: true },
)

const entries = computed<CustomJournalEntry[]>(
  () => allEntries.value.filter(e => e.sheetId === activeSheet.value.id),
)

const countBySheet = computed(() => {
  const map = new Map<string, number>()
  for (const e of allEntries.value) {
    map.set(e.sheetId, (map.get(e.sheetId) ?? 0) + 1)
  }
  return map
})

function selectSheet(sheetId: string): void {
  selectedSheetId.value = sheetId
  resetForm()
  statusMessage.value = ''
  pasteErrors.value = []
  confirmAction.value = null
  if (route.query.sheet !== sheetId) {
    router.replace({ query: { ...route.query, sheet: sheetId } })
  }
}

function addSheet(): void {
  const nextNumber = allSheets.value.length + 1
  const newSheet: CustomJournalSheet = {
    id: createCustomSheetId(),
    name: `シート${nextNumber}`,
    includeInExport: true,
  }
  const nextSheets = [...allSheets.value, newSheet]
  store.saveCustomJournalEntries(props.year, allEntries.value, nextSheets)
  selectSheet(newSheet.id)
  statusMessage.value = `「${newSheet.name}」を追加しました。`
}

function saveSheetName(): void {
  const trimmed = sheetNameDraft.value.trim()
  if (!trimmed) {
    sheetNameDraft.value = activeSheet.value.name
    return
  }
  if (trimmed === activeSheet.value.name) return
  const nextSheets = allSheets.value.map(s => (
    s.id === activeSheet.value.id ? { ...s, name: trimmed } : s
  ))
  store.saveCustomJournalEntries(props.year, allEntries.value, nextSheets)
  statusMessage.value = `シート名を「${trimmed}」に変更しました。`
}

function toggleSheetExport(event: Event): void {
  const checked = (event.target as HTMLInputElement).checked
  const nextSheets = allSheets.value.map(s => (
    s.id === activeSheet.value.id ? { ...s, includeInExport: checked } : s
  ))
  store.saveCustomJournalEntries(props.year, allEntries.value, nextSheets)
  statusMessage.value = checked
    ? `「${activeSheet.value.name}」を CSV 書き出し対象に含めました。`
    : `「${activeSheet.value.name}」を CSV 書き出し対象から外しました。`
}

function clearActiveSheet(): void {
  const nextEntries = allEntries.value.filter(e => e.sheetId !== activeSheet.value.id)
  store.saveCustomJournalEntries(props.year, nextEntries, allSheets.value)
  resetForm()
  confirmAction.value = null
  statusMessage.value = `「${activeSheet.value.name}」の仕訳をすべて削除しました。`
}

function deleteActiveSheet(): void {
  if (allSheets.value.length <= 1) return
  const targetId = activeSheet.value.id
  const targetName = activeSheet.value.name
  const nextSheets = allSheets.value.filter(s => s.id !== targetId)
  const nextEntries = allEntries.value.filter(e => e.sheetId !== targetId)
  store.saveCustomJournalEntries(props.year, nextEntries, nextSheets)
  confirmAction.value = null
  selectSheet(nextSheets[0].id)
  statusMessage.value = `シート「${targetName}」を削除しました。`
}

function defaultDateForYear(year: number): string {
  const now = new Date()
  if (now.getFullYear() === year) {
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const dd = String(now.getDate()).padStart(2, '0')
    return `${year}-${mm}-${dd}`
  }
  return `${year}-01-01`
}

const form = reactive({
  date: defaultDateForYear(props.year),
  debitAccount: '',
  creditAccount: '',
  amount: '',
  description: '',
})

watch(
  () => props.year,
  (nextYear) => {
    resetForm(nextYear)
    statusMessage.value = ''
    pasteErrors.value = []
    confirmAction.value = null
  },
)

function resetForm(targetYear = props.year): void {
  editingId.value = null
  formError.value = ''
  form.date = defaultDateForYear(targetYear)
  form.debitAccount = ''
  form.creditAccount = ''
  form.amount = ''
  form.description = ''
}

const totalAmount = computed(() => entries.value.reduce((sum, e) => sum + e.amount, 0))

const debitBreakdown = computed(() => {
  const map = new Map<string, number>()
  for (const e of entries.value) {
    map.set(e.debitAccount, (map.get(e.debitAccount) ?? 0) + e.amount)
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
})

const issuesById = computed(() => {
  const map = new Map<string, ReturnType<typeof validateCustomJournalEntry>>()
  for (const entry of entries.value) {
    const issues = validateCustomJournalEntry(entry, props.year)
    if (issues.length > 0) map.set(entry.id, issues)
  }
  return map
})

const errorCount = computed(() => {
  let count = 0
  for (const list of issuesById.value.values()) {
    if (list.some(i => i.level === 'error')) count += 1
  }
  return count
})

const warningCount = computed(() => {
  let count = 0
  for (const list of issuesById.value.values()) {
    if (list.some(i => i.level === 'warning')) count += 1
  }
  return count
})

function submitEntry(): void {
  formError.value = ''
  statusMessage.value = ''
  const parsedAmount = Number(String(form.amount).replace(/[,円¥\s]/g, ''))
  const normalized = normalizeCustomJournalEntry({
    id: editingId.value ?? createCustomJournalId(),
    sheetId: activeSheet.value.id,
    date: form.date,
    debitAccount: form.debitAccount,
    debitSubAccount: '',
    creditAccount: form.creditAccount,
    creditSubAccount: '',
    amount: parsedAmount,
    description: form.description,
    debitTax: 'auto',
    creditTax: 'auto',
  })

  if (!normalized) {
    formError.value = '日付（YYYY-MM-DD）・借方勘定科目・貸方勘定科目・1円以上の金額を正しく入力してください。'
    return
  }

  const next = editingId.value
    ? allEntries.value.map(e => (e.id === editingId.value ? normalized : e))
    : [...allEntries.value, normalized]

  store.saveCustomJournalEntries(props.year, next, allSheets.value)
  const wasEditing = Boolean(editingId.value)
  resetForm()
  if (wasEditing) entryFormOpen.value = false
  statusMessage.value = wasEditing ? '仕訳を更新しました。' : '追加仕訳を登録しました。'
}

function startEdit(entry: CustomJournalEntry): void {
  editingId.value = entry.id
  form.date = entry.date
  form.debitAccount = entry.debitAccount
  form.creditAccount = entry.creditAccount
  form.amount = String(entry.amount)
  form.description = entry.description
  formError.value = ''
  statusMessage.value = ''
  entryFormOpen.value = true
}

function cancelEdit(): void {
  resetForm()
  entryFormOpen.value = false
}

function deleteEntry(id: string): void {
  const next = allEntries.value.filter(e => e.id !== id)
  store.saveCustomJournalEntries(props.year, next, allSheets.value)
  if (editingId.value === id) resetForm()
  statusMessage.value = '仕訳を削除しました。'
}

function appendFromText(): void {
  pasteErrors.value = []
  statusMessage.value = ''
  const parsed = parseCustomJournalText(pasteText.value, activeSheet.value.id)
  if (parsed.errors.length > 0) {
    pasteErrors.value = parsed.errors
    return
  }
  const next = [...allEntries.value, ...parsed.entries]
  store.saveCustomJournalEntries(props.year, next, allSheets.value)
  const addedSum = parsed.entries.reduce((sum, e) => sum + e.amount, 0)
  pasteText.value = ''
  bulkImportOpen.value = false
  statusMessage.value = `「${activeSheet.value.name}」に ${parsed.entries.length} 件（¥${formatMoney(addedSum)}）を追記しました。`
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
  <section class="detail-layout custom-journal-layout" aria-labelledby="section-heading">
    <div class="detail-panel main-frame custom-journal-panel">
      <header class="panel-header">
        <div>
          <h2 class="panel-title">追加仕訳</h2>
          <p class="panel-note">
            データソースごとにシートを分けて仕訳を管理し、会計ソフト向け CSV 書き出しに合流できます。
            補助科目や税区分は書き出し側の設定に従って処理されます。
          </p>
        </div>
      </header>

      <div class="sheet-tabs" role="tablist" aria-label="追加仕訳シート一覧">
        <button
          v-for="sheet in allSheets"
          :key="sheet.id"
          type="button"
          role="tab"
          class="sheet-tab"
          :class="{
            active: sheet.id === activeSheet.id,
            excluded: !sheet.includeInExport,
          }"
          :aria-selected="sheet.id === activeSheet.id"
          @click="selectSheet(sheet.id)"
        >
          <span class="sheet-tab-name">{{ sheet.name }}</span>
          <span class="sheet-tab-count">{{ countBySheet.get(sheet.id) ?? 0 }}</span>
          <span v-if="!sheet.includeInExport" class="sheet-excluded-badge">除外</span>
        </button>
        <button type="button" class="sheet-tab add-sheet-tab" @click="addSheet">
          ＋ シートを追加
        </button>
      </div>

      <div class="sheet-toolbar">
        <label class="sheet-name-field">
          <span>シート名</span>
          <input
            v-model="sheetNameDraft"
            type="text"
            maxlength="30"
            @blur="saveSheetName"
            @keydown.enter.prevent="saveSheetName"
          >
        </label>

        <label class="sheet-export-check">
          <input
            type="checkbox"
            :checked="activeSheet.includeInExport"
            @change="toggleSheetExport"
          >
          <span>CSV 書き出しに含める</span>
        </label>

        <div class="sheet-actions">
          <template v-if="confirmAction === 'clear'">
            <span class="confirm-label">このシートの全 {{ entries.length }} 件を削除？</span>
            <button type="button" class="mini-button danger-button" @click="clearActiveSheet">削除する</button>
            <button type="button" class="mini-button" @click="confirmAction = null">キャンセル</button>
          </template>
          <template v-else-if="confirmAction === 'delete-sheet'">
            <span class="confirm-label">シート「{{ activeSheet.name }}」を削除？</span>
            <button type="button" class="mini-button danger-button" @click="deleteActiveSheet">シートを削除</button>
            <button type="button" class="mini-button" @click="confirmAction = null">キャンセル</button>
          </template>
          <template v-else>
            <button
              v-if="entries.length > 0"
              type="button"
              class="mini-button"
              @click="confirmAction = 'clear'"
            >
              中身を空にする
            </button>
            <button
              v-if="allSheets.length > 1"
              type="button"
              class="mini-button danger-button"
              @click="confirmAction = 'delete-sheet'"
            >
              シートを削除
            </button>
          </template>
        </div>
      </div>

      <div class="summary-bar">
        <div class="summary-metric">
          <span class="metric-label">このシートの件数</span>
          <strong class="metric-value">{{ entries.length }} 件</strong>
        </div>
        <div class="summary-metric">
          <span class="metric-label">合計金額</span>
          <strong class="metric-value">¥{{ formatMoney(totalAmount) }}</strong>
        </div>
        <div v-if="debitBreakdown.length > 0" class="breakdown-chips">
          <span v-for="[name, sum] in debitBreakdown" :key="name" class="breakdown-chip">
            {{ name }}: ¥{{ formatMoney(sum) }}
          </span>
        </div>
      </div>

      <p v-if="errorCount > 0" class="callout error" role="status">
        ❗ {{ errorCount }} 件の仕訳にエラー（年度外の日付など）があります。書き出し前に修正してください。
      </p>
      <p v-if="warningCount > 0" class="callout warning" role="status">
        ❓ 普通預金・当座預金を含む仕訳が {{ warningCount }} 件あります。会計ソフト側の銀行自動連携と二重計上にならないかご注意ください。
      </p>

      <p v-if="statusMessage" class="status-text" role="status">✅ {{ statusMessage }}</p>

      <details
        class="collapsible-panel"
        :open="entryFormOpen"
        @toggle="onEntryFormToggle"
      >
        <summary class="collapsible-summary">
          {{ editingId ? '仕訳を編集' : `「${activeSheet.name}」に仕訳を1件追加` }}
        </summary>
        <form
          name="custom-journal-entry"
          aria-label="追加仕訳フォーム"
          class="entry-form-body"
          @submit.prevent="submitEntry"
        >
          <datalist id="custom-account-suggestions">
            <option v-for="acc in COMMON_CUSTOM_ACCOUNTS" :key="acc" :value="acc" />
          </datalist>

          <div class="form-grid">
            <label class="field">
              <span>日付 <small>*</small></span>
              <input v-model="form.date" name="date" type="date" required>
            </label>
            <label class="field">
              <span>借方勘定科目 <small>*</small></span>
              <input
                v-model="form.debitAccount"
                name="debitAccount"
                type="text"
                list="custom-account-suggestions"
                placeholder="例: 車両費"
                required
              >
            </label>
            <label class="field">
              <span>貸方勘定科目 <small>*</small></span>
              <input
                v-model="form.creditAccount"
                name="creditAccount"
                type="text"
                list="custom-account-suggestions"
                placeholder="例: 事業主借"
                required
              >
            </label>
            <label class="field">
              <span>金額（円） <small>*</small></span>
              <input
                v-model="form.amount"
                name="amount"
                type="number"
                min="1"
                step="1"
                placeholder="例: 3500"
                required
              >
            </label>
            <label class="field field-desc">
              <span>摘要</span>
              <input
                v-model="form.description"
                name="description"
                type="text"
                placeholder="例: ENEOS 給油 / 〇〇 売上など"
              >
            </label>
          </div>

          <div class="form-actions">
            <button type="submit" class="button">
              {{ editingId ? '変更を保存' : '追加仕訳に登録' }}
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
          <div class="bulk-import-head">
            <p class="panel-note">
              ヘッダ行付きの CSV やスプレッドシートからのタブ区切りテキストを貼り付けて追記できます（列順はヘッダ名から自動認識します）。
            </p>
            <button type="button" class="mini-button" @click="openGuideModal">
              使い方を見る
            </button>
          </div>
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
              このシートに追記
            </button>
          </div>
          <ul v-if="pasteErrors.length > 0" class="paste-error-list" role="alert">
            <li v-for="(err, idx) in pasteErrors" :key="idx">{{ err }}</li>
          </ul>
        </div>
      </details>

      <div v-if="entries.length === 0" class="empty-box">
        「{{ activeSheet.name }}」にはまだ仕訳がありません。上のフォームから入力するか、CSV / タブ区切りで一括追記してください。
      </div>

      <div v-else class="table-wrap">
        <table class="journal-table">
          <thead>
            <tr>
              <th class="col-date">日付</th>
              <th>借方勘定科目</th>
              <th>貸方勘定科目</th>
              <th class="col-amount">金額</th>
              <th>摘要</th>
              <th class="col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="entry in entries"
              :key="entry.id"
              :class="{ 'is-editing': editingId === entry.id }"
            >
              <td class="col-date">
                <span>{{ entry.date }}</span>
                <span
                  v-for="(issue, idx) in (issuesById.get(entry.id) ?? [])"
                  :key="idx"
                  class="issue-badge"
                  :class="issue.level"
                  :title="issue.message"
                >
                  {{ issue.level === 'error' ? '❗' : '❓' }}
                </span>
              </td>
              <td><strong>{{ entry.debitAccount }}</strong></td>
              <td><strong>{{ entry.creditAccount }}</strong></td>
              <td class="col-amount">¥{{ formatMoney(entry.amount) }}</td>
              <td class="col-desc" :title="entry.description">{{ entry.description || '—' }}</td>
              <td class="col-actions">
                <div class="row-actions">
                  <button type="button" class="mini-button" @click="startEdit(entry)">編集</button>
                  <button type="button" class="mini-button danger-button" @click="deleteEntry(entry.id)">削除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer class="custom-journal-footer">
        <span class="footer-note">登録したシートは「4. CSV 書き出し」で配達売上と一緒に CSV 出力できます。</span>
        <RouterLink class="button" :to="{ name: 'export', params: { year } }">
          4. CSV 書き出しへ進む →
        </RouterLink>
      </footer>
    </div>

    <dialog
      ref="guideDialogRef"
      class="guide-dialog"
      aria-labelledby="custom-journal-guide-title"
      @click="onGuideDialogClick"
    >
      <div class="guide-dialog-inner">
        <header class="guide-dialog-head">
          <h3 id="custom-journal-guide-title" class="guide-dialog-title">AI を使った CSV 一括登録の方法</h3>
          <button type="button" class="mini-button" aria-label="閉じる" @click="closeGuideModal">閉じる</button>
        </header>

        <div class="guide-dialog-body">
          <section class="guide-section">
            <h4>1. やりたいこと</h4>
            <p>
              仕訳に入力したい <strong>明細の写真・PDF・画面テキスト（＝データソース）</strong> を用意し、ブラウザのサイドバー AI に読み取らせて
              <strong>CSV（カンマ区切りの表テキスト）</strong> に変換してもらい、この画面へ貼り付けて一気に登録します。
            </p>
            <p class="guide-note">
              1 件ずつ手で打ち直す手間を省きつつ、AI が出した結果を自分の目で確認してから取り込めます。
            </p>
          </section>

          <section class="guide-section">
            <h4>2. やること（4 ステップ）</h4>
            <ol class="guide-steps">
              <li>
                <strong>元になる明細（データソース）を用意する</strong><br>
                プリペイドカードやクレジットカードの利用履歴（スクリーンショット画像・PDF・CSV）、他社サービスの支払明細などを用意します。
              </li>
              <li>
                <strong>このページを開いたまま、サイドバー AI を開く</strong><br>
                Chrome の「Gemini に聞く」や Edge の「Copilot チャット」は、いま開いているページの入力フォームを読み取れます。
              </li>
              <li>
                <strong>指示例をコピーして送信し、明細を渡す</strong><br>
                指示例をコピーして AI に送ると、何から何を抜き出すか聞かれます。用意した画像や PDF を添付し、「ガソリン代だけ抜き出して。借方は車両費、貸方は事業主借で」のように伝えると、この画面に合った CSV を作ってくれます。
              </li>
              <li>
                <strong>CSV をコピーして貼り付け、「このシートに追記」を押す</strong><br>
                AI が出力した枠のコピーボタンを押し、この画面の貼り付け欄へペーストして追記します（各列へ自動で振り分けられます）。
              </li>
            </ol>
          </section>

          <section class="guide-section">
            <h4>3. やれること（向いている例・注意が必要な例）</h4>
            <ul class="guide-list">
              <li>
                <strong>◎ 安定して得意なもの（おすすめ）</strong>
                <ul>
                  <li>プリペイドカード・クレジットカードの利用履歴画面のスクリーンショットや PDF</li>
                  <li>未対応サービスの売上明細・支払通知書（PDF・画像）</li>
                  <li>領収書メールの本文や、表形式のテキスト</li>
                </ul>
              </li>
              <li>
                <strong>△ できるが安定しにくいもの</strong>
                <ul>
                  <li>
                    <strong>レシートを机に並べて写真に撮って読み取らせる</strong> ことも可能です。ただし、写真の写り（傾き・反射・ぼけ）やレシートの印字のかすれ、AI の能力によって精度が大きく左右されるため、あまり安定しません。使う場合は取り込み後に件数と金額を必ず見直してください。
                  </li>
                </ul>
              </li>
            </ul>
          </section>

          <section class="guide-section">
            <h4>うまくいかなかったとき</h4>
            <p>
              抽出条件を変えてやり直したいときは、シート上部の <strong>「中身を空にする」</strong> を押してから、もう一度貼り付けてください。
            </p>
          </section>
        </div>

        <footer class="guide-dialog-foot">
          <button type="button" class="button" @click="closeGuideModal">閉じる</button>
        </footer>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.custom-journal-panel { display: grid; gap: 1rem; }

.sheet-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem;
  border-bottom: 1px solid var(--line);
  padding-bottom: .5rem;
}
.sheet-tab {
  display: inline-flex;
  align-items: center;
  gap: .35rem;
  padding: .4rem .85rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
}
.sheet-tab.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  font-weight: 700;
}
.sheet-tab.excluded { opacity: .68; }
.sheet-tab-count {
  font-size: var(--text-xs);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.sheet-excluded-badge {
  font-size: 0.68rem;
  padding: .05rem .3rem;
  border-radius: 999px;
  border: 1px solid var(--line);
  color: var(--muted);
}
.add-sheet-tab {
  border-style: dashed;
  color: var(--muted);
}

.sheet-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .65rem 1.15rem;
  padding: .65rem .85rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
}
.sheet-name-field {
  display: inline-flex;
  align-items: center;
  gap: .45rem;
  font-size: var(--text-xs);
  color: var(--muted);
}
.sheet-name-field input {
  width: 11rem;
  padding: .3rem .5rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 600;
}
.sheet-export-check {
  display: inline-flex;
  align-items: center;
  gap: .45rem;
  font-size: var(--text-sm);
  cursor: pointer;
}
.sheet-export-check input { accent-color: var(--accent); inline-size: 1rem; block-size: 1rem; }
.sheet-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem;
  margin-left: auto;
}
.confirm-label { font-size: var(--text-xs); color: var(--danger); font-weight: 600; }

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
.breakdown-chips { display: flex; flex-wrap: wrap; gap: .4rem; margin-left: auto; }
.breakdown-chip {
  font-size: var(--text-xs);
  padding: .2rem .55rem;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--paper);
}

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
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.field-desc { grid-column: span 2; }
.field { display: grid; align-content: start; gap: .25rem; font-size: var(--text-xs); color: var(--muted); }
.field small { color: var(--danger); }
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
.bulk-import-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
}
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
.journal-table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
.journal-table th,
.journal-table td {
  padding: .5rem .65rem;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: middle;
}
.journal-table th { background: var(--surface, var(--paper)); font-size: var(--text-xs); color: var(--muted); }
.journal-table tr:last-child td { border-bottom: none; }
.journal-table tr.is-editing { background: color-mix(in srgb, var(--accent) 8%, transparent); }
.col-date { white-space: nowrap; }
.col-amount { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.col-desc { max-width: 18rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.col-actions { white-space: nowrap; }
.row-actions { display: flex; gap: .35rem; }
.issue-badge { margin-left: .25rem; cursor: help; }
.danger-button { color: var(--danger); }

.guide-dialog {
  width: min(100% - 2rem, 40rem);
  max-height: min(85dvh, 46rem);
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 18px 42px rgba(15, 23, 42, 0.22);
}
.guide-dialog::backdrop {
  background: rgba(15, 23, 42, 0.45);
}
.guide-dialog-inner {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  max-height: min(85dvh, 46rem);
}
.guide-dialog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .75rem;
  padding: .9rem 1.15rem;
  border-bottom: 1px solid var(--line);
}
.guide-dialog-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 700;
}
.guide-dialog-body {
  overflow-y: auto;
  padding: 1rem 1.15rem;
  display: grid;
  gap: 1rem;
  font-size: var(--text-sm);
  line-height: 1.6;
}
.guide-section { display: grid; gap: .4rem; }
.guide-section h4 {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--accent-dark);
}
.guide-section p { margin: 0; }
.guide-note {
  padding: .5rem .7rem;
  border-left: 3px solid var(--accent);
  background: var(--surface, var(--paper));
  color: var(--muted);
  font-size: var(--text-xs);
}
.guide-steps,
.guide-list {
  margin: 0;
  padding-left: 1.25rem;
  display: grid;
  gap: .45rem;
}
.guide-list ul {
  margin: .25rem 0 0;
  padding-left: 1.15rem;
  display: grid;
  gap: .2rem;
}
.guide-dialog-foot {
  display: flex;
  justify-content: flex-end;
  padding: .75rem 1.15rem;
  border-top: 1px solid var(--line);
}
.custom-journal-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .65rem 1rem;
  padding-top: .85rem;
  border-top: 1px solid var(--line);
}
.footer-note {
  color: var(--muted);
  font-size: var(--text-xs);
}

@media (max-width: 720px) {
  .form-grid { grid-template-columns: 1fr; }
  .field-desc { grid-column: auto; }
  .sheet-actions { margin-left: 0; }
}
</style>
