import { onBeforeUnmount, onMounted, toValue, type MaybeRefOrGetter } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useConfirmDialog } from './useConfirmDialog.ts'

export function useUnsavedChangesGuard(isDirty: MaybeRefOrGetter<boolean>) {
  const { confirm } = useConfirmDialog()

  async function confirmDiscardIfDirty(): Promise<boolean> {
    if (!toValue(isDirty)) return true
    return confirm({
      title: '未保存の変更があります',
      message: '変更内容が保存されていません。このまま移動して変更を破棄しますか？',
      confirmLabel: '破棄して移動',
      cancelLabel: 'この画面に残る',
      tone: 'danger',
    })
  }

  onBeforeRouteLeave(async () => {
    return confirmDiscardIfDirty()
  })

  onBeforeRouteUpdate(async (to, from) => {
    if (to.fullPath === from.fullPath) return true
    return confirmDiscardIfDirty()
  })

  function handleBeforeUnload(event: BeforeUnloadEvent): void {
    if (!toValue(isDirty)) return
    event.preventDefault()
    event.returnValue = ''
  }

  onMounted(() => {
    window.addEventListener('beforeunload', handleBeforeUnload)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', handleBeforeUnload)
  })

  return { confirmDiscardIfDirty }
}
