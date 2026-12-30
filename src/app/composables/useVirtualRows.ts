import { computed, onBeforeUnmount, onMounted, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'

export interface UseVirtualRowsOptions<T> {
  containerRef: Ref<HTMLElement | null>
  items: MaybeRefOrGetter<readonly T[]>
  estimateHeight: (item: T) => number
  overscan?: number
}

function findStartIndex(offsets: Float64Array, count: number, scrollTop: number): number {
  let low = 0
  let high = count
  while (low < high) {
    const mid = (low + high) >>> 1
    if (offsets[mid + 1] <= scrollTop) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  return low
}

export function useVirtualRows<T>(options: UseVirtualRowsOptions<T>) {
  const overscan = options.overscan ?? 16
  const scrollTop = ref(0)
  const viewportHeight = ref(640)

  let rafId: number | null = null
  let resizeObserver: ResizeObserver | null = null

  const layout = computed(() => {
    const list = toValue(options.items)
    const count = list.length
    const offsets = new Float64Array(count + 1)
    let total = 0
    for (let i = 0; i < count; i++) {
      offsets[i] = total
      total += options.estimateHeight(list[i])
    }
    offsets[count] = total
    return { list, count, offsets, totalHeight: total }
  })

  const range = computed(() => {
    const { list, count, offsets, totalHeight } = layout.value
    if (count === 0) {
      return {
        start: 0,
        end: 0,
        visibleItems: [] as T[],
        topSpacer: 0,
        bottomSpacer: 0,
      }
    }

    const top = Math.max(0, scrollTop.value)
    const bottom = top + Math.max(viewportHeight.value, 300)
    const rawStart = findStartIndex(offsets, count, top)
    let rawEnd = findStartIndex(offsets, count, bottom) + 1
    if (rawEnd > count) rawEnd = count

    const start = Math.max(0, rawStart - overscan)
    const end = Math.min(count, rawEnd + overscan)

    return {
      start,
      end,
      visibleItems: list.slice(start, end),
      topSpacer: offsets[start],
      bottomSpacer: Math.max(0, totalHeight - offsets[end]),
    }
  })

  function onScroll(): void {
    if (rafId !== null) return
    rafId = window.requestAnimationFrame(() => {
      rafId = null
      const el = options.containerRef.value
      if (el) scrollTop.value = el.scrollTop
    })
  }

  function syncViewport(): void {
    const el = options.containerRef.value
    if (!el) return
    viewportHeight.value = el.clientHeight || 640
    scrollTop.value = el.scrollTop
  }

  function resetScroll(): void {
    scrollTop.value = 0
    const el = options.containerRef.value
    if (el) el.scrollTop = 0
  }

  function attach(el: HTMLElement | null): void {
    detach()
    if (!el) return
    el.addEventListener('scroll', onScroll, { passive: true })
    syncViewport()
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => syncViewport())
      resizeObserver.observe(el)
    }
  }

  function detach(): void {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (resizeObserver) {
      resizeObserver.disconnect()
      resizeObserver = null
    }
  }

  watch(
    options.containerRef,
    (el, prev) => {
      if (prev) prev.removeEventListener('scroll', onScroll)
      attach(el)
    },
    { flush: 'post' },
  )

  onMounted(() => {
    attach(options.containerRef.value)
  })

  onBeforeUnmount(() => {
    const el = options.containerRef.value
    if (el) el.removeEventListener('scroll', onScroll)
    detach()
  })

  return {
    visibleItems: computed(() => range.value.visibleItems),
    topSpacer: computed(() => range.value.topSpacer),
    bottomSpacer: computed(() => range.value.bottomSpacer),
    resetScroll,
  }
}
