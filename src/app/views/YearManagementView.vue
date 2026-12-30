<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useConfirmDialog } from '../composables/useConfirmDialog.ts'
import {
  buildAppBackupFilename,
  exportAppBackup,
  parseAppBackup,
  restoreAppBackup,
} from '../storage/appBackup.ts'
import { MAX_VALID_YEAR, MIN_VALID_YEAR, validateNewYear } from '../stores/yearLifecycle.ts'
import { useYearsStore } from '../stores/years.ts'

const store = useYearsStore()
const route = useRoute()
const router = useRouter()
const { confirm } = useConfirmDialog()

const suggestedYear = computed(() => {
  const current = new Date().getFullYear()
  if (!store.years.list.includes(current)) return current
  const latest = Math.max(...store.years.list)
  return Math.min(latest + 1, 9999)
})
const yearInput = ref(suggestedYear.value)
const creating = ref(false)
const sourceYear = ref<number | null>(null)
const carryoverYears = computed(() => store.years.list.filter(year => year < yearInput.value))
const input = ref<HTMLInputElement | null>(null)
const createButton = ref<HTMLButtonElement | null>(null)
const restoreInput = ref<HTMLInputElement | null>(null)
const status = ref('')
const error = ref('')
const busy = ref(false)

watch(carryoverYears, (available) => {
  if (sourceYear.value !== null && !available.includes(sourceYear.value)) {
    sourceYear.value = null
  }
})

async function startCreating(): Promise<void> {
  creating.value = true
  yearInput.value = suggestedYear.value
  sourceYear.value = null
  error.value = ''
  status.value = ''
  await nextTick()
  input.value?.focus()
}

onMounted(() => {
  if (route.query.create === '1') {
    void startCreating()
    void router.replace({ name: 'years' })
  }
})

function resetForm(): void {
  creating.value = false
  sourceYear.value = null
  error.value = ''
}

async function cancelForm(): Promise<void> {
  resetForm()
  status.value = ''
  await nextTick()
  createButton.value?.focus()
}

async function submit(): Promise<void> {
  if (busy.value) return
  const year = Math.trunc(Number(yearInput.value))
  const validationError = validateNewYear(year, store.years.list)
  if (validationError) {
    error.value = validationError
    status.value = ''
    input.value?.focus()
    return
  }

  busy.value = true
  error.value = ''
  status.value = ''
  try {
    await store.createYear(year, sourceYear.value)
    status.value = `${year}年度を作成しました。`
    resetForm()
    await nextTick()
    createButton.value?.focus()
  } catch (err) {
    console.error('[YearManagementView] createYear failed:', err)
    error.value = `${year}年度を作成できませんでした。`
  } finally {
    busy.value = false
  }
}

async function confirmReset(year: number): Promise<void> {
  if (busy.value) return
  const ok = await confirm({
    title: `${year}年度の初期化`,
    message: `${year}年度の取引・帳簿・設定をすべて削除します。削除したデータは元に戻せません。初期化しますか？`,
    confirmLabel: '初期化する',
    tone: 'danger',
  })
  if (!ok) return

  busy.value = true
  error.value = ''
  status.value = ''
  try {
    await store.resetYear(year)
    resetForm()
    status.value = `${year}年度を削除しました。`
    await nextTick()
    createButton.value?.focus()
  } catch {
    error.value = `${year}年度を初期化できませんでした。`
  } finally {
    busy.value = false
  }
}

async function exportBackup(): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = ''
  status.value = ''
  try {
    const payload = await exportAppBackup()
    const filename = buildAppBackupFilename()
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    status.value = `全データのバックアップ（${filename}）を書き出しました。`
  } catch (err) {
    console.error('[YearManagementView] exportAppBackup failed:', err)
    error.value = 'バックアップを書き出せませんでした。'
  } finally {
    busy.value = false
  }
}

function triggerRestore(): void {
  if (busy.value) return
  error.value = ''
  status.value = ''
  restoreInput.value?.click()
}

async function handleRestoreFile(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement | null
  const file = target?.files?.[0]
  if (target) target.value = ''
  if (!file || busy.value) return

  busy.value = true
  error.value = ''
  status.value = ''
  try {
    const parsed = parseAppBackup(await file.text())
    if (!parsed.ok) {
      error.value = parsed.error
      return
    }
    const ok = await confirm({
      title: 'バックアップから復元',
      message: '現在のすべての年度・設定・取引データを、バックアップの内容で上書きします。復元しますか？',
      confirmLabel: '復元する',
      tone: 'danger',
    })
    if (!ok) return

    await restoreAppBackup(parsed.backup)
    window.location.reload()
  } catch (err) {
    console.error('[YearManagementView] restoreAppBackup failed:', err)
    error.value = 'バックアップの復元に失敗しました。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="detail-layout" aria-labelledby="section-heading">
    <div class="detail-panel main-frame">
      <button v-if="!creating" ref="createButton" class="button" type="button" :disabled="busy" :aria-expanded="creating" @click="startCreating">
        年度の作成
      </button>

      <form v-if="creating" class="year-form" aria-labelledby="year-form-heading" @submit.prevent="submit">
        <h2 id="year-form-heading">年度の作成</h2>
        <div class="field">
          <label for="new-year">作成する年度</label>
          <input id="new-year" ref="input" v-model.number="yearInput" type="number" :min="MIN_VALID_YEAR" :max="MAX_VALID_YEAR" step="1" required />
        </div>

        <div class="field">
          <label for="source-year">前年度から引き継ぐ</label>
          <select id="source-year" v-model="sourceYear" :disabled="!carryoverYears.length" aria-describedby="carryover-description">
            <option :value="null">引き継がない</option>
            <option v-for="year in carryoverYears" :key="year" :value="year">{{ year }}年度</option>
          </select>
          <small id="carryover-description">利用サービス・仕訳・銀行取引の設定を引き継ぎます。</small>
        </div>

        <div class="form-row">
          <button class="button" type="submit" :disabled="busy">作成</button>
          <button class="text-button" type="button" :disabled="busy" @click="cancelForm">キャンセル</button>
        </div>
      </form>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <p v-else-if="status" class="status-text" role="status">{{ status }}</p>

      <section v-if="store.years.list.length" class="year-list" aria-labelledby="year-list-heading">
        <h2 id="year-list-heading">作成済みの年度</h2>
        <ul>
          <li v-for="year in store.years.list" :key="year">
            <span class="year-label">{{ year }}年度</span>
            <div class="year-actions">
              <RouterLink
                class="mini-button"
                :to="{ name: 'import', params: { year } }"
              >
                開く →
              </RouterLink>
              <button
                class="text-button year-reset"
                type="button"
                :disabled="busy"
                :aria-label="`${year}年度を初期化`"
                @click="confirmReset(year)"
              >初期化</button>
            </div>
          </li>
        </ul>
      </section>

      <section class="backup-section" aria-labelledby="backup-heading">
        <h2 id="backup-heading">データのバックアップと復元</h2>
        <p class="backup-note">すべての年度の設定・確認履歴・取込済み取引データを1つの JSON ファイルへ書き出したり、復元したりできます。</p>
        <div class="backup-actions">
          <button class="button button-secondary" type="button" :disabled="busy" @click="exportBackup">
            バックアップを書き出し
          </button>
          <button class="button button-secondary" type="button" :disabled="busy" @click="triggerRestore">
            バックアップから復元
          </button>
          <input
            ref="restoreInput"
            type="file"
            accept=".json,application/json"
            class="sr-only"
            @change="handleRestoreFile"
          />
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.year-form { margin-top: 1rem; display: grid; gap: .75rem; }
.year-list, .backup-section { margin-top: 1.5rem; padding-top: 1.5rem; border-top: 1px solid var(--line); }
.backup-note { margin-top: .35rem; font-size: var(--text-xs); color: var(--muted); }
.backup-actions { margin-top: .75rem; display: flex; flex-wrap: wrap; gap: .6rem; }
.year-list ul { list-style: none; padding: 0; margin: .5rem 0 0; }
.year-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem 1rem;
  min-height: 3.25rem;
  padding: 0.4rem 0;
  font-variant-numeric: tabular-nums;
}
.year-list li + li { border-top: 1px solid var(--line); }
.year-label { font-weight: 600; }
.year-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem 1rem; }
.year-reset { color: var(--danger); }
</style>
