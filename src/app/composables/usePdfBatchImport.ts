import { computed, ref, shallowRef } from 'vue'

export interface PdfBatchPreviewItem<TStatement> {
  fileName: string
  file?: File
  status: 'valid' | 'other-year' | 'error'
  statement?: TStatement
  error?: string
  willUpdate?: boolean
}

export function usePdfBatchImport<TStatement>(options: {
  parseFile: (file: File, signal: AbortSignal) => Promise<TStatement>
  classifyStatement: (statement: TStatement, fileName: string) => PdfBatchPreviewItem<TStatement>
}) {
  const parsing = ref(false)
  const parseCurrent = ref(0)
  const parseTotal = ref(0)
  const parseCurrentFile = ref('')
  const previewItems = shallowRef<PdfBatchPreviewItem<TStatement>[]>([])
  const importMessage = ref('')
  let abortController: AbortController | null = null

  const validPreviewItems = computed(() =>
    previewItems.value.filter(item => item.status === 'valid' && item.statement),
  )
  const issuePreviewItems = computed(() =>
    previewItems.value.filter(item => item.status !== 'valid'),
  )

  async function handleFiles(fileList: FileList | readonly File[] | null): Promise<void> {
    if (!fileList || fileList.length === 0) return
    const pdfFiles = Array.from(fileList).filter(f => f.name.toLowerCase().endsWith('.pdf'))
    if (pdfFiles.length === 0) {
      importMessage.value = 'PDF ファイルを選択してください。'
      return
    }

    parsing.value = true
    parseCurrent.value = 0
    parseTotal.value = pdfFiles.length
    parseCurrentFile.value = ''
    importMessage.value = ''
    abortController = new AbortController()
    const { signal } = abortController
    const outcomes: PdfBatchPreviewItem<TStatement>[] = []
    let aborted = false

    try {
      for (let i = 0; i < pdfFiles.length; i++) {
        if (signal.aborted) {
          aborted = true
          break
        }
        const file = pdfFiles[i]
        parseCurrent.value = i + 1
        parseCurrentFile.value = file.name
        try {
          const statement = await options.parseFile(file, signal)
          outcomes.push({
            ...options.classifyStatement(statement, file.name),
            file,
          })
        } catch (error) {
          if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
            aborted = true
            break
          }
          outcomes.push({
            fileName: file.name,
            file,
            status: 'error',
            error: error instanceof Error ? error.message : 'PDF を読み込めませんでした。',
          })
        }
      }
      previewItems.value = outcomes
      if (aborted) {
        importMessage.value = outcomes.length > 0
          ? `読み込みを中断しました（${outcomes.length} / ${pdfFiles.length} 件まで解析済み）。`
          : '読み込みを中断しました。'
      }
    } finally {
      parsing.value = false
      parseCurrent.value = 0
      parseTotal.value = 0
      parseCurrentFile.value = ''
      abortController = null
    }
  }

  function cancelParsing(): void {
    abortController?.abort()
  }

  function clearPreview(): void {
    previewItems.value = []
  }

  return {
    parsing,
    parseCurrent,
    parseTotal,
    parseCurrentFile,
    previewItems,
    importMessage,
    validPreviewItems,
    issuePreviewItems,
    handleFiles,
    cancelParsing,
    clearPreview,
  }
}
