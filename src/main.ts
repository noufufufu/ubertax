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
