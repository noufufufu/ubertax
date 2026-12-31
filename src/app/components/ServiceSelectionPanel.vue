<script setup lang="ts">
import { services, type ServiceId } from '../services.ts'

const props = defineProps<{
  selectedServices: readonly ServiceId[]
}>()

const emit = defineEmits<{
  toggleService: [serviceId: ServiceId, checked: boolean]
}>()

function setSelected(id: ServiceId, selected: boolean): void {
  emit('toggleService', id, selected)
}

function modeBadgeLabel(id: ServiceId): string {
  if (id === 'uber') return '週ごとの売上明細 (PDF)'
  if (id === 'rocketnow') return '支払明細書 (手入力／AI補助)'
  return '支払通知書 (PDF)'
}
</script>

<template>
  <div class="service-list">
    <div
      v-for="svc in services"
      :key="svc.id"
      class="service-card"
      :class="{ 'is-selected': props.selectedServices.includes(svc.id) }"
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
              <span class="svc-dot" :class="`svc-${svc.id}`" aria-hidden="true" />
              <strong>{{ svc.label }}</strong>
              <span class="status-pill" :class="props.selectedServices.includes(svc.id) ? 'ok' : 'muted'">
                {{ props.selectedServices.includes(svc.id) ? `利用中・${modeBadgeLabel(svc.id)}` : modeBadgeLabel(svc.id) }}
              </span>
            </span>
            <small>{{ svc.description }}</small>
          </span>
        </button>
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
</style>
