<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLegalFooter from './app/components/AppLegalFooter.vue'
import AppSidebar from './app/components/AppSidebar.vue'
import ConfirmDialog from './app/components/ConfirmDialog.vue'
import { useAppUpdate } from './app/composables/useAppUpdate.ts'
import { sections, type SectionDefinition, type SectionKey } from './app/sections.ts'
import { formatStorageErrorMessage, subscribeStorageError } from './app/storage/appStorage.ts'
import { useYearsStore } from './app/stores/years.ts'

const store = useYearsStore()
const route = useRoute()
const router = useRouter()
const isNarrowViewport = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 48rem)').matches

const sidebarCollapsed = ref(isNarrowViewport())
const storageErrorMessage = ref<string | null>(null)
const {
  updateAvailable,
  remoteLatest,
  dismissed,
  reloadToUpdate,
  dismissUpdate,
} = useAppUpdate()
const showAppUpdateBanner = computed(() => updateAvailable.value && !dismissed.value)

watch(
  () => route.fullPath,
  () => {
    if (isNarrowViewport()) {
      sidebarCollapsed.value = true
    }
  },
)

let unsubscribeStorageError: (() => void) | undefined

function dismissStorageError(): void {
  storageErrorMessage.value = null
}

onMounted(() => {
  window.addEventListener('storage', store.syncFromStorage)
  unsubscribeStorageError = subscribeStorageError((detail) => {
    storageErrorMessage.value = formatStorageErrorMessage(detail)
  })
})

onUnmounted(() => {
  window.removeEventListener('storage', store.syncFromStorage)
  unsubscribeStorageError?.()
})

watch(
  () => store.years.list,
  (list) => {
    const paramYear = route.params.year
    if (typeof paramYear === 'string' && !list.includes(Number(paramYear))) {
      void router.replace({ name: 'home' })
    }
  },
)

function reloadPage(): void {
  window.location.reload()
}

const pageTitle = computed(() => {
  if (route.name === 'home') return ''
  if (route.name === 'years') return sections.years.heading
  const year = route.params.year
  const key = String(route.name ?? '') as SectionKey
  const section: SectionDefinition | undefined = key in sections ? sections[key] : undefined
  if (!section) return ''
  const title = section.heading ?? section.label
  return year ? `${year}年度 ${title}` : title
})
</script>

<template>
  <div class="app-layout">
    <AppSidebar
      v-if="route.name !== 'home'"
      :collapsed="sidebarCollapsed"
      @toggle="sidebarCollapsed = !sidebarCollapsed"
    />
    <main
      class="shell workspace"
      :class="{ 'list-workspace': route.meta.listWorkspace }"
    >
      <div v-if="pageTitle || showAppUpdateBanner || store.yearData.stale || storageErrorMessage">
        <header v-if="pageTitle" class="workspace-header">
          <h1 id="section-heading" class="workspace-title">{{ pageTitle }}</h1>
        </header>
        <div v-if="showAppUpdateBanner" class="workspace-update is-info" role="status">
          <div class="workspace-update-body">
            <p>
              <strong>新しいバージョンが公開されています</strong>
              <span v-if="remoteLatest?.date">（{{ remoteLatest.date }} 更新）</span>
            </p>
            <p v-if="remoteLatest?.items?.[0]" class="workspace-update-detail">
              {{ remoteLatest.items[0] }}
            </p>
          </div>
          <div class="workspace-update-actions">
            <button type="button" class="button" @click="reloadToUpdate">再読み込みして更新</button>
            <button type="button" class="button button-secondary" @click="dismissUpdate">後で</button>
          </div>
        </div>
        <div v-if="storageErrorMessage" class="workspace-update">
          <p role="alert">{{ storageErrorMessage }}</p>
          <button type="button" class="button button-secondary" @click="dismissStorageError">閉じる</button>
        </div>
        <div v-if="store.yearData.stale" class="workspace-update">
          <p role="alert">{{ store.yearData.year }}年度の取引が更新されました。再読み込みしてください。</p>
          <button type="button" class="button" @click="reloadPage">再読み込み</button>
        </div>
      </div>
      <RouterView v-slot="{ Component, route: currentRoute }">
        <component :is="Component" :key="currentRoute.params.year ? currentRoute.path : undefined" />
      </RouterView>
      <AppLegalFooter />
    </main>
    <ConfirmDialog />
  </div>
</template>
