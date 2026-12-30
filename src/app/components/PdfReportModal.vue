<script setup lang="ts">
import type { PageRawInput } from 'pdfstencil'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  buildRedactedPages,
  computeAutoRedactions,
  detectPdfStatementFormat,
  extractRawPdfPages,
  findHitStringBox,
  findIntersectingStringBoxes,
  getStringBoxes,
  makeBoxKey,
  renderRedactedPageToCanvas,
  verifyRedactedWithStencil,
  type DragRect,
  type FormatDetectionResult,
  type RedactedReportPayload,
  type StencilVerificationSummary,
} from '../../domain/pdf/redaction.ts'
import { APP_VERSION } from '../storage/appStorage.ts'

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      callback: (token: string) => void
      'expired-callback'?: () => void
      'error-callback'?: () => void
    },
  ) => string
  reset: (widgetId?: string) => void
  remove: (widgetId?: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const props = withDefaults(defineProps<{
  open: boolean
  file: File | null
  errorContext?: string
}>(), {
  errorContext: '',
})

const emit = defineEmits<{
  close: []
}>()

const reportEndpoint = (import.meta.env.VITE_REPORT_ENDPOINT ?? '').trim()
const turnstileSiteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim()
const hasEndpoint = reportEndpoint.length > 0
const hasTurnstile = turnstileSiteKey.length > 0

const dialogEl = ref<HTMLDialogElement | null>(null)
const canvasStageEl = ref<HTMLDivElement | null>(null)
const previewCanvasEl = ref<HTMLCanvasElement | null>(null)
const turnstileContainerEl = ref<HTMLDivElement | null>(null)

const rawPages = shallowRef<PageRawInput[]>([])
const detection = ref<FormatDetectionResult | null>(null)
const autoRedactions = ref<Map<string, string>>(new Map())
const redactedKeys = ref<Set<string>>(new Set())
const maskDmcDetails = ref(true)
const currentPageIndex = ref(0)
const hoveredBoxId = ref<string | null>(null)
const dragRect = ref<DragRect | null>(null)
const hoverHint = ref('文字をクリックで黒豆腐 ON/OFF、ドラッグで範囲一括マスク')
const verification = ref<StencilVerificationSummary | null>(null)
const verifying = ref(false)
const parsing = ref(false)
const sending = ref(false)
const parseError = ref<string | null>(null)
const confirmChecked = ref(false)
const userComment = ref('')
const turnstileToken = ref('')
const submitResult = ref<{ ok: boolean; message: string } | null>(null)

let currentScale = 1
let verifySeq = 0
let parseSeq = 0
let pointerStart: { x: number; y: number } | null = null
let isDraggingCanvas = false
let turnstileWidgetId: string | null = null
let turnstileScriptPromise: Promise<TurnstileApi | null> | null = null

const isUnknownFormat = computed(
  () => !parsing.value && detection.value?.format === 'unknown',
)
const isSupportedFormat = computed(
  () =>
    !parsing.value &&
    detection.value !== null &&
    detection.value.format !== 'unknown' &&
    rawPages.value.length > 0,
)
const currentRawPage = computed(() => rawPages.value[currentPageIndex.value] ?? null)

const canDownload = computed(() => isSupportedFormat.value && !sending.value)
const canSubmit = computed(() => {
  if (!isSupportedFormat.value || sending.value || !confirmChecked.value) return false
  if (!hasEndpoint) return false
  if (hasTurnstile && !turnstileToken.value) return false
  return true
})

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function buildCurrentRedactedPages(): PageRawInput[] {
  return buildRedactedPages(rawPages.value, redactedKeys.value)
}

function computeCanvasScale(page: PageRawInput): number {
  const stageWidth = Math.max(300, (canvasStageEl.value?.clientWidth ?? 640) - 28)
  const fitScale = stageWidth / page.viewport.width
  return Math.max(0.5, Math.min(fitScale, 1.5))
}

function renderPreviewCanvas(): void {
  const canvas = previewCanvasEl.value
  const rawPage = currentRawPage.value
  if (!canvas || !rawPage) return

  const redactedPages = buildCurrentRedactedPages()
  const redactedPage = redactedPages[currentPageIndex.value]
  if (!redactedPage) return

  currentScale = computeCanvasScale(redactedPage)
  renderRedactedPageToCanvas(canvas, redactedPage, redactedKeys.value, {
    scale: currentScale,
    hoveredBoxId: hoveredBoxId.value,
    dragRect: dragRect.value,
  })
}

async function refreshStencilVerification(): Promise<void> {
  if (!detection.value || detection.value.format === 'unknown' || rawPages.value.length === 0) {
    verification.value = null
    return
  }

  const seq = ++verifySeq
  verifying.value = true
  try {
    const summary = await verifyRedactedWithStencil(
      buildCurrentRedactedPages(),
      detection.value.format,
    )
    if (seq !== verifySeq) return
    verification.value = summary
  } finally {
    if (seq === verifySeq) {
      verifying.value = false
    }
  }
}

function applyAutoRedactions(): void {
  if (!detection.value || detection.value.format === 'unknown') return
  const map = computeAutoRedactions(rawPages.value, detection.value.format, {
    maskDmcDetails: maskDmcDetails.value,
  })
  autoRedactions.value = map
  redactedKeys.value = new Set(map.keys())
}

function loadTurnstileScript(): Promise<TurnstileApi | null> {
  if (!hasTurnstile) return Promise.resolve(null)
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve) => {
      const script = document.createElement('script')
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.defer = true
      script.onload = () => resolve(window.turnstile ?? null)
      script.onerror = () => resolve(null)
      document.head.appendChild(script)
    })
  }
  return turnstileScriptPromise
}

function cleanupTurnstile(): void {
  if (turnstileWidgetId && window.turnstile) {
    try {
      window.turnstile.remove(turnstileWidgetId)
    } catch {
      // ignore cleanup error
    }
  }
  turnstileWidgetId = null
  turnstileToken.value = ''
}

async function mountTurnstileIfNeeded(): Promise<void> {
  if (!hasTurnstile || !hasEndpoint || !isSupportedFormat.value) return
  await nextTick()
  const container = turnstileContainerEl.value
  if (!container) return
  cleanupTurnstile()
  const api = await loadTurnstileScript()
  if (!api || !props.open || !turnstileContainerEl.value) return
  turnstileWidgetId = api.render(turnstileContainerEl.value, {
    sitekey: turnstileSiteKey,
    callback: (token) => {
      turnstileToken.value = token
    },
    'expired-callback': () => {
      turnstileToken.value = ''
    },
    'error-callback': () => {
      turnstileToken.value = ''
    },
  })
}

async function analyzeFile(file: File): Promise<void> {
  const seq = ++parseSeq
  rawPages.value = []
  detection.value = null
  autoRedactions.value = new Map()
  redactedKeys.value = new Set()
  currentPageIndex.value = 0
  hoveredBoxId.value = null
  dragRect.value = null
  hoverHint.value = '文字をクリックで黒豆腐 ON/OFF、ドラッグで範囲一括マスク'
  verification.value = null
  parseError.value = null
  confirmChecked.value = false
  userComment.value = ''
  submitResult.value = null
  parsing.value = true
  cleanupTurnstile()

  try {
    const pages = await extractRawPdfPages(file)
    if (seq !== parseSeq) return
    rawPages.value = pages
    detection.value = detectPdfStatementFormat(pages)
    if (detection.value.format !== 'unknown') {
      applyAutoRedactions()
    }
  } catch (err) {
    if (seq !== parseSeq) return
    parseError.value = `PDF の読み込みに失敗しました: ${err instanceof Error ? err.message : String(err)}`
  } finally {
    if (seq === parseSeq) {
      parsing.value = false
      if (detection.value && detection.value.format !== 'unknown') {
        await nextTick()
        renderPreviewCanvas()
        void refreshStencilVerification()
        void mountTurnstileIfNeeded()
      }
    }
  }
}

function buildPayload(): RedactedReportPayload {
  if (!detection.value || detection.value.format === 'unknown') {
    throw new Error('対象外の書式です')
  }
  const redactedPages = buildCurrentRedactedPages()
  const payload: RedactedReportPayload = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    format: detection.value.format,
    errorContext: props.errorContext,
    userComment: userComment.value.trim().slice(0, 500),
    originalFileSizeBytes: props.file?.size ?? 0,
    pageCount: redactedPages.length,
    redactedBoxCount: redactedKeys.value.size,
    redactedPages,
    clientVerification: {
      score: verification.value?.score ?? 0,
      failedValidations: verification.value?.failedValidations ?? [],
    },
  }
  if (turnstileToken.value) {
    payload.turnstileToken = turnstileToken.value
  }
  return payload
}

async function handleSubmit(): Promise<void> {
  if (!canSubmit.value) return
  sending.value = true
  submitResult.value = null

  try {
    const payload = buildPayload()
    const body = JSON.stringify(payload)
    const response = await fetch(reportEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`HTTP ${response.status}${detail ? `: ${detail.slice(0, 120)}` : ''}`)
    }
    submitResult.value = {
      ok: true,
      message: `マスク済みデータを送信しました（${formatBytes(new Blob([body]).size)}）。ご協力ありがとうございます。`,
    }
    if (turnstileWidgetId && window.turnstile) {
      window.turnstile.reset(turnstileWidgetId)
      turnstileToken.value = ''
    }
  } catch (err) {
    submitResult.value = {
      ok: false,
      message: `送信に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    }
  } finally {
    sending.value = false
  }
}

function handleDownloadJson(): void {
  if (!canDownload.value) return
  const payload = buildPayload()
  delete payload.turnstileToken
  const json = JSON.stringify(payload, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `redacted-${payload.format}-report.json`
  a.click()
  URL.revokeObjectURL(url)
}

function toggleDmcDetails(): void {
  applyAutoRedactions()
  submitResult.value = null
  renderPreviewCanvas()
  void refreshStencilVerification()
}

function resetAutoMask(): void {
  applyAutoRedactions()
  submitResult.value = null
  renderPreviewCanvas()
  void refreshStencilVerification()
}

function clearCurrentPageMask(): void {
  const page = currentRawPage.value
  if (!page) return
  const next = new Set(redactedKeys.value)
  for (const box of getStringBoxes(page)) {
    next.delete(makeBoxKey(page.pageNumber, box.id))
  }
  redactedKeys.value = next
  submitResult.value = null
  renderPreviewCanvas()
  void refreshStencilVerification()
}

function changePage(delta: number): void {
  const next = currentPageIndex.value + delta
  if (next < 0 || next >= rawPages.value.length) return
  currentPageIndex.value = next
  hoveredBoxId.value = null
  dragRect.value = null
  renderPreviewCanvas()
}

function getCanvasPdfCoords(event: PointerEvent): { x: number; y: number } {
  const canvas = previewCanvasEl.value
  if (!canvas) return { x: 0, y: 0 }
  const rect = canvas.getBoundingClientRect()
  return {
    x: (event.clientX - rect.left) / currentScale,
    y: (event.clientY - rect.top) / currentScale,
  }
}

function onCanvasPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || !currentRawPage.value || !previewCanvasEl.value) return
  pointerStart = getCanvasPdfCoords(event)
  isDraggingCanvas = false
  previewCanvasEl.value.setPointerCapture(event.pointerId)
}

function onCanvasPointerMove(event: PointerEvent): void {
  const page = currentRawPage.value
  if (!page) return
  const pos = getCanvasPdfCoords(event)

  if (pointerStart) {
    const dist = Math.hypot(pos.x - pointerStart.x, pos.y - pointerStart.y)
    if (dist > 4) {
      isDraggingCanvas = true
      dragRect.value = {
        left: pointerStart.x,
        top: pointerStart.y,
        right: pos.x,
        bottom: pos.y,
      }
      renderPreviewCanvas()
      return
    }
  }

  const hit = findHitStringBox(page, pos.x, pos.y)
  const nextHoverId = hit ? hit.id : null
  if (nextHoverId !== hoveredBoxId.value) {
    hoveredBoxId.value = nextHoverId
    if (hit) {
      const key = makeBoxKey(page.pageNumber, hit.id)
      const isMasked = redactedKeys.value.has(key)
      const reason = autoRedactions.value.get(key)
      hoverHint.value = isMasked
        ? `クリックでマスク解除${reason ? `（自動判定: ${reason}）` : '（手動マスク）'}`
        : `クリックで黒豆腐化: 「${hit.label.slice(0, 24)}」`
    } else {
      hoverHint.value = '文字をクリックで黒豆腐 ON/OFF、ドラッグで範囲一括マスク'
    }
    renderPreviewCanvas()
  }
}

function onCanvasPointerUp(event: PointerEvent): void {
  const page = currentRawPage.value
  if (!page || !pointerStart) return

  if (isDraggingCanvas && dragRect.value) {
    const targets = findIntersectingStringBoxes(page, dragRect.value)
    dragRect.value = null
    pointerStart = null
    isDraggingCanvas = false
    if (targets.length > 0) {
      const next = new Set(redactedKeys.value)
      for (const box of targets) {
        next.add(makeBoxKey(page.pageNumber, box.id))
      }
      redactedKeys.value = next
      submitResult.value = null
      renderPreviewCanvas()
      void refreshStencilVerification()
    } else {
      renderPreviewCanvas()
    }
    return
  }

  const pos = getCanvasPdfCoords(event)
  pointerStart = null
  isDraggingCanvas = false
  dragRect.value = null

  const hit = findHitStringBox(page, pos.x, pos.y)
  if (hit) {
    const key = makeBoxKey(page.pageNumber, hit.id)
    const next = new Set(redactedKeys.value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    redactedKeys.value = next
    submitResult.value = null
    renderPreviewCanvas()
    void refreshStencilVerification()
  }
}

function onCanvasPointerLeave(): void {
  if (!pointerStart && hoveredBoxId.value !== null) {
    hoveredBoxId.value = null
    hoverHint.value = '文字をクリックで黒豆腐 ON/OFF、ドラッグで範囲一括マスク'
    renderPreviewCanvas()
  }
}

function requestClose(): void {
  if (dialogEl.value?.open) {
    dialogEl.value.close('close')
  } else {
    emit('close')
  }
}

function onDialogClose(): void {
  if (dialogEl.value) {
    dialogEl.value.returnValue = ''
  }
  cleanupTurnstile()
  if (props.open) {
    emit('close')
  }
}

function onWindowResize(): void {
  if (props.open && isSupportedFormat.value) {
    renderPreviewCanvas()
  }
}

// Fallback light-dismiss for browsers without <dialog closedby="any">
let pressedOutsideDialog = false
function isOutsideDialog(event: PointerEvent, dlg: HTMLDialogElement): boolean {
  const r = dlg.getBoundingClientRect()
  return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
}
function onDialogPointerDown(event: PointerEvent): void {
  if ('closedBy' in HTMLDialogElement.prototype) return
  if (dialogEl.value) {
    pressedOutsideDialog = isOutsideDialog(event, dialogEl.value)
  }
}
function onDialogPointerUp(event: PointerEvent): void {
  if ('closedBy' in HTMLDialogElement.prototype) return
  if (pressedOutsideDialog && dialogEl.value && isOutsideDialog(event, dialogEl.value)) {
    dialogEl.value.close('dismiss')
  }
  pressedOutsideDialog = false
}

watch(
  () => [props.open, props.file] as const,
  async ([isOpen, file]) => {
    const dlg = dialogEl.value
    if (!dlg) return

    if (isOpen) {
      if (!dlg.open) {
        dlg.showModal()
      }
      if (file) {
        await analyzeFile(file)
      }
    } else if (dlg.open) {
      dlg.close('prop-close')
    }
  },
  { flush: 'post' },
)

onMounted(() => {
  window.addEventListener('resize', onWindowResize)
  if (props.open && dialogEl.value && !dialogEl.value.open) {
    dialogEl.value.showModal()
    if (props.file) {
      void analyzeFile(props.file)
    }
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onWindowResize)
  cleanupTurnstile()
})
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialogEl"
      class="pdf-report-dialog"
      closedby="any"
      aria-labelledby="pdf-report-dialog-title"
      @close="onDialogClose"
      @pointerdown="onDialogPointerDown"
      @pointerup="onDialogPointerUp"
    >
      <div class="report-dialog-inner">
        <header class="report-dialog-head">
          <div>
            <h1 id="pdf-report-dialog-title" class="report-dialog-title">
              読み込みに失敗した明細の報告（個人情報マスク確認）
            </h1>
            <p class="report-dialog-sub">
              PDF 原本ではなく、ブラウザ内で個人情報を「█」に置換したテキスト配置データのみを作成します。
            </p>
          </div>
          <button type="button" class="mini-button" @click="requestClose">閉じる</button>
        </header>

        <div class="report-dialog-body">
          <div v-if="parsing" class="callout">
            PDF をブラウザ内で解析・自動マスクしています…
          </div>

          <div v-else-if="parseError" class="callout danger" role="alert">
            {{ parseError }}
          </div>

          <div v-else-if="isUnknownFormat" class="callout warning" role="alert">
            <strong class="unknown-title">未知の書式です</strong>
            <p class="unknown-body">
              Uber Eats（週次売上明細）または出前館（支払通知書）の書式として認識できませんでした。
              対象外の PDF は安全のためプレビューおよび送信を行いません。
            </p>
          </div>

          <div v-else-if="isSupportedFormat && detection" class="report-workspace">
            <div class="preview-pane">
              <div class="preview-toolbar">
                <div class="toolbar-group">
                  <button
                    type="button"
                    class="mini-button"
                    :disabled="currentPageIndex <= 0"
                    @click="changePage(-1)"
                  >
                    ← 前のページ
                  </button>
                  <span class="page-indicator">
                    {{ currentPageIndex + 1 }} / {{ rawPages.length }} ページ
                  </span>
                  <button
                    type="button"
                    class="mini-button"
                    :disabled="currentPageIndex >= rawPages.length - 1"
                    @click="changePage(1)"
                  >
                    次のページ →
                  </button>
                </div>
                <div class="toolbar-group">
                  <button type="button" class="mini-button" @click="resetAutoMask">
                    自動マスクに戻す
                  </button>
                  <button type="button" class="mini-button danger" @click="clearCurrentPageMask">
                    このページを全解除
                  </button>
                </div>
              </div>

              <div ref="canvasStageEl" class="canvas-stage">
                <canvas
                  ref="previewCanvasEl"
                  class="preview-canvas"
                  :style="{ cursor: hoveredBoxId ? 'pointer' : 'crosshair' }"
                  aria-label="マスク済み送信データのプレビュー"
                  @pointerdown="onCanvasPointerDown"
                  @pointermove="onCanvasPointerMove"
                  @pointerup="onCanvasPointerUp"
                  @pointerleave="onCanvasPointerLeave"
                />
              </div>
              <span class="canvas-hint">{{ hoverHint }}</span>
            </div>

            <div class="side-pane">
              <section class="side-card">
                <h2>解析・マスク状況</h2>
                <div class="meta-row">
                  <span
                    class="status-pill"
                    :class="detection.format === 'uber' ? 'svc-badge-uber' : 'svc-badge-demaekan'"
                  >
                    {{ detection.label }}
                  </span>
                  <span class="status-pill muted">マスク済み: {{ redactedKeys.size }} 箇所</span>
                </div>
                <div v-if="file" class="meta-row">
                  <span>{{ rawPages.length }}ページ / 元ファイル {{ formatBytes(file.size) }}</span>
                </div>
                <label v-if="detection.format === 'dmc'" class="check-row">
                  <input v-model="maskDmcDetails" type="checkbox" @change="toggleDmcDetails" />
                  <span>出前館の明細テーブル内「注文ID」「配達エリア」も自動で黒豆腐にする</span>
                </label>
              </section>

              <section class="side-card">
                <div class="card-head-row">
                  <h2>マスク後データのパーサー再現確認</h2>
                  <span
                    class="status-pill"
                    :class="
                      verifying
                        ? 'pending'
                        : verification?.ok
                          ? 'ok'
                          : verification
                            ? 'error'
                            : 'muted'
                    "
                  >
                    <template v-if="verifying">検証中…</template>
                    <template v-else-if="verification?.errorMessage">解析例外</template>
                    <template v-else-if="verification?.ok">
                      再現OK（検証 {{ verification.totalValidations }}件通過）
                    </template>
                    <template v-else-if="verification">
                      検証NG（{{ verification.failedValidations.length }}/{{ verification.totalValidations }}件）
                    </template>
                    <template v-else>未検証</template>
                  </span>
                </div>
                <p v-if="verification" class="stencil-summary">
                  <template v-if="verification.errorMessage">
                    再現エラー: {{ verification.errorMessage }}
                  </template>
                  <template v-else-if="verification.failedValidations.length > 0">
                    失敗した検証: {{ verification.failedValidations.map(f => f.label).join(' / ') }}
                  </template>
                  <template v-else>
                    マスク済みデータのみでパーサー再現可能です（スコア {{ verification.score.toFixed(2) }}）。
                  </template>
                </p>
              </section>

              <section class="side-card">
                <label class="field-label">
                  <span>補足メモ（任意・個人情報は書かないでください）</span>
                  <textarea
                    v-model="userComment"
                    class="field-textarea"
                    maxlength="500"
                    placeholder="例：調整金額の行でエラーになった 等"
                  />
                </label>
              </section>

              <section class="side-card confirm-box">
                <label class="check-row">
                  <input v-model="confirmChecked" type="checkbox" />
                  <span>
                    <strong>プレビュー上のすべてのページを確認し、氏名・住所・電話番号・口座情報などの個人情報が消えていることを確認しました。</strong>
                    <br />
                    ※左のプレビューに映っている文字データのみが使用されます（PDF 原本は送信されません）。残っている箇所はクリックまたはドラッグで黒塗りできます。
                  </span>
                </label>
              </section>

              <div v-if="hasEndpoint && hasTurnstile" ref="turnstileContainerEl" class="turnstile-box" />

              <div v-if="!hasEndpoint" class="callout warning">
                送信先の受付エンドポイントが未接続のため、現在は「マスク済み JSON を保存」のみ利用できます。
              </div>

              <div
                v-if="submitResult"
                class="callout"
                :class="submitResult.ok ? 'ok' : 'danger'"
                role="status"
              >
                {{ submitResult.message }}
              </div>
            </div>
          </div>
        </div>

        <footer class="report-dialog-foot">
          <div class="foot-actions">
            <button
              type="button"
              class="mini-button"
              :disabled="!canDownload"
              @click="handleDownloadJson"
            >
              マスク済み JSON を保存
            </button>
          </div>
          <div class="foot-actions">
            <button type="button" class="button button-secondary" @click="requestClose">
              キャンセル
            </button>
            <button
              v-if="hasEndpoint"
              type="button"
              class="button"
              :disabled="!canSubmit"
              @click="handleSubmit"
            >
              {{ sending ? '送信中…' : 'マスク済みデータを送信' }}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog.pdf-report-dialog {
  width: min(96vw, 64rem);
  max-height: 92dvh;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 24px 60px -18px rgba(15, 23, 42, .38);
}

dialog.pdf-report-dialog:modal {
  overscroll-behavior: contain;
}

dialog.pdf-report-dialog::backdrop {
  background: rgba(15, 23, 42, .5);
  backdrop-filter: blur(2px);
  overflow: hidden;
  overscroll-behavior: contain;
}

.report-dialog-inner {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  max-height: 92dvh;
}

.report-dialog-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .65rem;
  padding: .9rem 1.2rem;
  border-bottom: 1px solid var(--line);
}

.report-dialog-title {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 800;
  letter-spacing: -0.01em;
}

.report-dialog-sub {
  margin: .18rem 0 0;
  font-size: var(--text-xs);
  color: var(--muted);
}

.report-dialog-body {
  overflow-y: auto;
  padding: 1rem 1.2rem 1.2rem;
  display: grid;
  gap: .9rem;
}

.report-dialog-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .75rem;
  padding: .85rem 1.2rem;
  border-top: 1px solid var(--line);
  background: var(--surface-tint);
}

.report-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(17rem, 1fr);
  gap: 1rem;
  align-items: start;
}

@media (max-width: 54rem) {
  .report-workspace {
    grid-template-columns: minmax(0, 1fr);
  }
}

.preview-pane {
  display: grid;
  gap: .6rem;
  min-width: 0;
}

.preview-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
}

.toolbar-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem;
}

.page-indicator {
  font-size: var(--text-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.canvas-stage {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: #e2e8f0;
  padding: 14px;
  max-height: 58dvh;
  overflow: auto;
  display: grid;
  justify-items: center;
}

.preview-canvas {
  display: block;
  background: #ffffff;
  box-shadow: 0 6px 20px rgba(15, 23, 42, .14);
  touch-action: none;
}

.canvas-hint {
  font-size: var(--text-xs);
  color: var(--muted);
  min-height: 1.3em;
}

.side-pane {
  display: grid;
  gap: .75rem;
}

.side-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
  padding: .8rem .9rem;
  display: grid;
  gap: .5rem;
}

.side-card h2 {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 800;
  color: var(--ink);
}

.card-head-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .4rem;
}

.meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem .55rem;
  font-size: var(--text-xs);
  color: var(--muted);
}

.check-row {
  display: flex;
  align-items: flex-start;
  gap: .5rem;
  font-size: var(--text-xs);
  line-height: 1.45;
  cursor: pointer;
}

.check-row input[type="checkbox"] {
  margin-top: .18rem;
  flex: none;
}

.confirm-box {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.field-label {
  display: grid;
  gap: .28rem;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--ink-soft);
}

.field-textarea {
  width: 100%;
  min-height: 3.8rem;
  padding: .45rem .65rem;
  border: 1px solid var(--control-border);
  border-radius: .65rem;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--text-xs);
  resize: vertical;
}

.stencil-summary {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  line-height: 1.5;
  white-space: pre-wrap;
}

.unknown-title {
  display: block;
  margin-bottom: .25rem;
}

.unknown-body {
  margin: 0;
  font-size: var(--text-xs);
}

.callout.danger {
  border-color: var(--danger-border);
  background: var(--danger-bg);
  color: var(--danger-dark);
}

.callout.warning {
  border-color: var(--warning-border);
  background: var(--warning-bg);
  color: var(--warning-text);
}

.turnstile-box {
  min-height: 4.1rem;
}

.foot-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .5rem;
}
</style>
