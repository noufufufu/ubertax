import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './app/router/index.ts'
import { useYearsStore } from './app/stores/years.ts'
import { registerWebMcpTools } from './app/webmcp/register.ts'
import './app/styles/tokens.css'
import './app/styles/base.css'
import './app/styles/components.css'
import './app/styles/import-panel.css'

const PRELOAD_RELOAD_KEY = 'ubertax:preload-reloaded'

window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem(PRELOAD_RELOAD_KEY) ?? '0')
    const now = Date.now()
    if (Number.isFinite(last) && now - last < 30_000) {
      return
    }
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(now))
  } catch {
    // sessionStorage が使えない環境でも 1 回リロードを試みる
  }
  event.preventDefault()
  window.location.reload()
})

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(router)
app.mount('#app')

router.isReady().then(() => {
  const store = useYearsStore(pinia)
  void store.initialize()
  void registerWebMcpTools({ store, router })
})
