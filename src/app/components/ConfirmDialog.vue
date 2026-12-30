<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useConfirmDialog } from '../composables/useConfirmDialog.ts'

const { state, resolve } = useConfirmDialog()
const cancelButtonRef = ref<HTMLButtonElement | null>(null)

watch(
  () => state.open,
  async (open) => {
    if (open) {
      await nextTick()
      cancelButtonRef.value?.focus()
    }
  },
)

function onKeydown(event: KeyboardEvent): void {
  if (state.open && event.key === 'Escape') {
    event.preventDefault()
    resolve(false)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.open"
      class="confirm-backdrop"
      role="presentation"
      @click.self="resolve(false)"
    >
      <div
        class="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
      >
        <h2 id="confirm-dialog-title" class="confirm-title">{{ state.title }}</h2>
        <p id="confirm-dialog-message" class="confirm-message">{{ state.message }}</p>
        <div class="confirm-actions">
          <button
            ref="cancelButtonRef"
            type="button"
            class="button"
            @click="resolve(false)"
          >
            {{ state.cancelLabel }}
          </button>
          <button
            type="button"
            class="button"
            :class="state.tone === 'danger' ? 'danger' : 'primary'"
            @click="resolve(true)"
          >
            {{ state.confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.confirm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(15, 23, 42, 0.45);
}

.confirm-dialog {
  width: min(100%, 28rem);
  display: grid;
  gap: .85rem;
  padding: 1.15rem 1.25rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  box-shadow: 0 18px 42px rgba(15, 23, 42, 0.22);
}

.confirm-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 700;
  color: var(--ink);
}

.confirm-message {
  margin: 0;
  white-space: pre-line;
  line-height: 1.55;
  color: var(--ink);
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: .55rem;
  margin-top: .25rem;
}

.button.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--on-accent);
}
.button.primary:hover {
  background: var(--accent-dark);
  border-color: var(--accent-dark);
}

.button.danger {
  background: var(--danger);
  border-color: var(--danger);
  color: #fff;
}
.button.danger:hover {
  background: var(--danger-dark);
  border-color: var(--danger-dark);
}
</style>
