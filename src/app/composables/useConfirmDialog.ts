import { reactive, readonly } from 'vue'

export interface ConfirmDialogOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
}

interface ConfirmDialogState {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  tone: 'danger' | 'primary'
}

const state = reactive<ConfirmDialogState>({
  open: false,
  title: '',
  message: '',
  confirmLabel: '実行',
  cancelLabel: 'キャンセル',
  tone: 'primary',
})

let activeResolver: ((confirmed: boolean) => void) | null = null

export function useConfirmDialog() {
  function confirm(options: ConfirmDialogOptions): Promise<boolean> {
    if (activeResolver) {
      activeResolver(false)
      activeResolver = null
    }
    state.title = options.title
    state.message = options.message
    state.confirmLabel = options.confirmLabel ?? '実行'
    state.cancelLabel = options.cancelLabel ?? 'キャンセル'
    state.tone = options.tone ?? 'primary'
    state.open = true

    return new Promise<boolean>((resolve) => {
      activeResolver = resolve
    })
  }

  function resolve(confirmed: boolean): void {
    state.open = false
    const fn = activeResolver
    activeResolver = null
    fn?.(confirmed)
  }

  return {
    state: readonly(state),
    confirm,
    resolve,
  }
}
