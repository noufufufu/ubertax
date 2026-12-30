import { onBeforeUnmount, type Ref } from 'vue'

interface DragState {
  pointerId: number
  list: HTMLElement
  first: number
  initialSelection: number[]
  initialY: number
  y: number
  last: number | null
}

export function useDragRangeSelection(selected: Ref<number[]>, disabled: Ref<boolean>) {
  let drag: DragState | null = null
  let scrollFrame = 0
  let suppressClick = false

  function toggleItem(value: number, event: MouseEvent): void {
    if (event.detail !== 0 && suppressClick) return

    if (selected.value.includes(value)) {
      selected.value = selected.value.filter(item => item !== value)
    } else {
      selected.value = [...selected.value, value]
    }
  }

  function updateDragSelection(): void {
    cancelAnimationFrame(scrollFrame)
    if (!drag) return

    const { list, y, first } = drag
    const bounds = list.getBoundingClientRect()
    const hitY = Math.min(bounds.bottom - 2, Math.max(bounds.top + 2, y))
    const hit = document.elementFromPoint(bounds.left + list.clientWidth / 2, hitY)?.closest<HTMLElement>('[data-period]')
    if (hit && list.contains(hit)) {
      const last = Number(hit.dataset.period)
      if (last !== drag.last) {
        const lower = Math.min(first, last)
        const upper = Math.max(first, last)
        const range = Array.from({ length: upper - lower + 1 }, (_, index) => lower + index)
        selected.value = [...new Set([...drag.initialSelection, ...range])]
        drag.last = last
      }
    }

    const previousScroll = list.scrollTop
    if (y < bounds.top + 22) list.scrollTop -= 5
    if (y > bounds.bottom - 22) list.scrollTop += 5
    if (list.scrollTop !== previousScroll) {
      scrollFrame = requestAnimationFrame(updateDragSelection)
    }
  }

  function startDrag(event: PointerEvent): void {
    if (event.button !== 0 || disabled.value || drag) return
    suppressClick = false
    if (event.pointerType === 'touch') return

    const target = event.target as HTMLElement | null
    const row = target?.closest<HTMLElement>('[data-period]')
    if (!row || !(event.currentTarget instanceof HTMLElement)) return

    drag = {
      pointerId: event.pointerId,
      list: event.currentTarget,
      first: Number(row.dataset.period),
      initialSelection: selected.value,
      initialY: event.clientY,
      y: event.clientY,
      last: null,
    }
    row.setPointerCapture(event.pointerId)
  }

  function updateDrag(event: PointerEvent): void {
    if (event.pointerId !== drag?.pointerId) return

    drag.y = event.clientY
    if (!suppressClick && Math.abs(drag.y - drag.initialY) < 5) return

    suppressClick = true
    updateDragSelection()
  }

  function endDrag(event: PointerEvent): void {
    if (event.pointerId !== drag?.pointerId) return

    if (event.type === 'pointercancel') {
      selected.value = drag.initialSelection
    }
    drag = null
    cancelAnimationFrame(scrollFrame)
  }

  onBeforeUnmount(() => cancelAnimationFrame(scrollFrame))

  return {
    toggleItem,
    startDrag,
    updateDrag,
    endDrag,
  }
}
