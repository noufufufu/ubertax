<script setup lang="ts">
import { ref } from 'vue'
import { services, type ServiceId } from '../services.ts'
import ServiceFileGuide, { type ServiceFileGuideKind } from './ServiceFileGuide.vue'

const props = defineProps<{
  selectedServices: readonly ServiceId[]
}>()

const emit = defineEmits<{
  toggleService: [serviceId: ServiceId, checked: boolean]
}>()

const expandedService = ref<ServiceId | null>(null)

function toggleExpand(id: ServiceId): void {
  expandedService.value = expandedService.value === id ? null : id
}

function setSelected(id: ServiceId, selected: boolean): void {
  emit('toggleService', id, selected)
}

function modeBadgeLabel(id: ServiceId): string {
  if (id === 'uber') return '週ごとの売上明細 (PDF)'
  if (id === 'rocketnow') return '支払明細書 (手入力／AI補助)'
  return '支払通知書 (PDF)'
}

function guideKindFor(id: ServiceId): ServiceFileGuideKind {
  if (id === 'uber') return 'uber-pdf'
  if (id === 'rocketnow') return 'rocketnow-manual'
  return 'demaekan-pdf'
}
</script>

<template>
  <div class="service-list">
    <div
      v-for="svc in services"
      :key="svc.id"
      class="service-card"
      :class="{
        'is-selected': props.selectedServices.includes(svc.id),
        'is-expanded': expandedService === svc.id,
      }"
    >
      <div class="service-row">
        <button
          type="button"
          class="service-toggle-btn"
          :aria-pressed="props.selectedServices.includes(svc.id)"
          @click="setSelected(svc.id, !props.selectedServices.includes(svc.id))"
        >
          <span
            class="service-status-icon"
            :class="{ checked: props.selectedServices.includes(svc.id) }"
            aria-hidden="true"
          >
            {{ props.selectedServices.includes(svc.id) ? '✓' : '' }}
          </span>
          <span class="service-info">
            <span class="service-title-line">
              <strong>{{ svc.label }}</strong>
              <span class="status-pill" :class="props.selectedServices.includes(svc.id) ? 'ok' : 'muted'">
                {{ props.selectedServices.includes(svc.id) ? `利用中・${modeBadgeLabel(svc.id)}` : modeBadgeLabel(svc.id) }}
              </span>
            </span>
            <small>{{ svc.description }}</small>
          </span>
        </button>

        <button
          type="button"
          class="mini-button expand-btn"
          :aria-expanded="expandedService === svc.id"
          @click="toggleExpand(svc.id)"
        >
          {{ expandedService === svc.id ? '取得ガイドを閉じる ▴' : '取得ガイド・見本 ▾' }}
        </button>
      </div>

      <div v-if="expandedService === svc.id" class="service-drawer">
        <ServiceFileGuide :kind="guideKindFor(svc.id)" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.service-list { display: grid; gap: .65rem; }
.service-card {
  display: grid;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  overflow: hidden;
  transition: border-color 140ms ease;
}
.service-card.is-selected {
  border-color: var(--control-border);
}
.service-card:not(.is-selected) .service-row {
  background: var(--surface-tint);
}
.service-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .55rem .75rem;
  padding: .6rem .85rem;
}
.service-toggle-btn {
  flex: 1;
  min-width: 14rem;
  display: flex;
  align-items: center;
  gap: .65rem;
  padding: .15rem 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: start;
  cursor: pointer;
}
.service-status-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.35rem;
  height: 1.35rem;
  border-radius: 999px;
  border: 1.5px solid var(--folder-border);
  background: var(--paper);
  color: var(--on-accent);
  font-size: var(--text-xs);
  font-weight: 800;
  line-height: 1;
}
.service-status-icon.checked {
  border-color: var(--accent);
  background: var(--accent);
}
.service-info {
  flex: 1;
  min-width: 11rem;
  display: grid;
  gap: .15rem;
}
.service-title-line {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .45rem;
}
.service-info small { color: var(--muted); font-size: var(--text-base); }
.expand-btn { flex: none; }
.service-drawer {
  padding: .9rem 1rem 1rem;
  border-top: 1px solid var(--line);
  background: var(--surface-subtle);
}
</style>
