<script setup lang="ts">
import { ref, watchPostEffect } from 'vue'
import { calendarMonths, viewingPeriodLabel, type CalendarMonth } from '../../util/periods.ts'

export type PeriodTabCounts = Partial<Record<CalendarMonth | 'annual', number>>

const props = withDefaults(defineProps<{
  month?: CalendarMonth | null
  counts?: PeriodTabCounts
}>(), {
  month: null,
  counts: undefined,
})

function tabCount(tab: CalendarMonth | null): number | undefined {
  if (!props.counts) return undefined
  return tab === null ? props.counts.annual : props.counts[tab]
}
const emit = defineEmits<{
  select: [month: CalendarMonth | null]
}>()

const tabs: readonly (CalendarMonth | null)[] = [null, ...calendarMonths]
const tabList = ref<HTMLDivElement | null>(null)

watchPostEffect(() => {
  const selected = tabs.indexOf(props.month)
  const target = tabList.value?.children[selected]
  if (target instanceof HTMLElement) {
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
})

function scrollTabs(direction: number): void {
  const list = tabList.value
  if (!list) return
  list.scrollBy({ left: direction * list.clientWidth * 0.7 })
}

function moveToTab(event: KeyboardEvent, index: number): void {
  const last = tabs.length - 1
  let next: number
  switch (event.key) {
    case 'ArrowLeft':
      next = index === 0 ? last : index - 1
      break
    case 'ArrowRight':
      next = index === last ? 0 : index + 1
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = last
      break
    default:
      return
  }
  event.preventDefault()
  const target = tabList.value?.children[next]
  if (target instanceof HTMLElement) target.focus()
  emit('select', tabs[next])
}
</script>

<template>
  <div class="period-folder">
    <div class="period-rail">
      <button class="period-scroll" type="button" aria-label="タブを左へスクロール" @click="scrollTabs(-1)">‹</button>
      <div ref="tabList" class="period-tabs" role="tablist" aria-label="表示範囲">
        <button
          v-for="(tab, index) in tabs"
          :id="`period-tab-${tab ?? 'annual'}`"
          :key="tab ?? 'annual'"
          class="period-tab"
          :class="{ 'is-empty': tabCount(tab) === 0 }"
          type="button"
          role="tab"
          aria-controls="period-panel"
          :aria-selected="tab === month"
          :tabindex="tab === month ? 0 : -1"
          @click="emit('select', tab)"
          @keydown="moveToTab($event, index)"
        >{{ viewingPeriodLabel(tab) }}</button>
      </div>
      <button class="period-scroll" type="button" aria-label="タブを右へスクロール" @click="scrollTabs(1)">›</button>
    </div>
    <div
      id="period-panel"
      class="table-panel period-panel"
      role="tabpanel"
      :aria-labelledby="`period-tab-${month ?? 'annual'}`"
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.period-folder {
  container: period-folder / inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  min-block-size: 0;
  min-inline-size: 0;
  padding: .65rem .75rem;
}
.period-rail {
  display: flex;
  align-items: center;
  padding-bottom: .5rem;
  border-bottom: 1px solid var(--line);
}
.period-tabs {
  display: flex;
  align-items: center;
  flex: 1;
  gap: .25rem;
  padding-inline: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.period-scroll {
  display: none;
  flex: none;
  inline-size: 1.9rem;
  min-block-size: 2rem;
  padding: 0;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--ink);
  font-size: 1.3rem;
  cursor: pointer;
}
.period-scroll:hover { background: var(--surface-subtle); }
@container period-folder (max-width: 47rem) {
  .period-scroll { display: block; }
}
.period-tab {
  flex: none;
  min-inline-size: 3rem;
  min-block-size: 1.85rem;
  padding: .26rem .75rem;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--muted);
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}
.period-tab:hover { background: var(--surface-subtle); color: var(--ink); }
.period-tab.is-empty {
  opacity: .55;
  color: var(--muted);
}
.period-tab[aria-selected="true"] {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 700;
}
.period-tab:focus-visible, .period-scroll:focus-visible { outline-offset: -3px; }
.period-panel {
  padding: .5rem .35rem .35rem;
  border: 0;
  border-radius: 0;
  background: var(--paper);
}
</style>
