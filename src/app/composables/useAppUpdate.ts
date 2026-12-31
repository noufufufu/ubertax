import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

export interface ChangelogEntry {
  date: string
  items: string[]
}

export interface VersionManifest {
  buildId: string
  latest?: ChangelogEntry | null
}

const CHECK_INTERVAL_MS = 5 * 60 * 1000

export function hasRemoteUpdate(
  currentBuildId: string,
  remote: VersionManifest | null | undefined,
): boolean {
  return Boolean(currentBuildId && remote?.buildId && remote.buildId !== currentBuildId)
}

export function useAppUpdate() {
  const route = useRoute()
  const updateAvailable = ref(false)
  const remoteLatest = ref<ChangelogEntry | null>(null)
  const dismissed = ref(false)

  const currentBuildId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : ''
  let lastCheckedAt = Date.now()
  let checking = false

  async function checkForUpdate(force = false): Promise<void> {
    if (import.meta.env.DEV || typeof window === 'undefined') return
    if (checking) return
    if (!force && Date.now() - lastCheckedAt < CHECK_INTERVAL_MS) return

    checking = true
    lastCheckedAt = Date.now()
    try {
      const base = import.meta.env.BASE_URL || '/'
      const res = await fetch(`${base}version.json?t=${Date.now()}`, { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as VersionManifest | null
      if (hasRemoteUpdate(currentBuildId, data)) {
        updateAvailable.value = true
        remoteLatest.value = data?.latest ?? null
        dismissed.value = false
      }
    } catch {
      // ネットワーク一時断等でアプリ利用を妨げない
    } finally {
      checking = false
    }
  }

  function onVisibilityChange(): void {
    if (document.visibilityState === 'visible') {
      void checkForUpdate(false)
    }
  }

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibilityChange)
  })

  onUnmounted(() => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })

  watch(
    () => route.fullPath,
    () => {
      void checkForUpdate(false)
    },
  )

  function reloadToUpdate(): void {
    window.location.reload()
  }

  function dismissUpdate(): void {
    dismissed.value = true
  }

  return {
    updateAvailable,
    remoteLatest,
    dismissed,
    checkForUpdate,
    reloadToUpdate,
    dismissUpdate,
  }
}
