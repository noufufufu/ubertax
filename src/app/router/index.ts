import {
  createRouter,
  createWebHistory,
  type RouteLocationNormalizedLoaded,
} from 'vue-router'
import { exportFormats, type ExportFormatId } from '../../export/index.ts'
import { resolveViewingMonthParam } from '../composables/useViewingMonth.ts'
import { defaultServiceId, isServiceId, type ServiceId } from '../services.ts'
import { useYearsStore } from '../stores/years.ts'
import CustomJournalView from '../views/CustomJournalView.vue'
import ExportView from '../views/ExportView.vue'
import ImportView from '../views/ImportView.vue'
import LedgerInspectorView from '../views/LedgerInspectorView.vue'
import LedgerSettingsView from '../views/LedgerSettingsView.vue'
import OnboardingView from '../views/OnboardingView.vue'
import ReviewView from '../views/ReviewView.vue'
import YearManagementView from '../views/YearManagementView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    listWorkspace?: boolean
  }
}

const yearPath = '/:year(\\d{4})'
const legacyServicePath = `${yearPath}/services/:service`

const yearRoutes = new Set([
  'import',
  'settings',
  'review',
  'export',
  'custom-journal',
  'ledger',
])

const formatIds = new Set<string>(exportFormats.map(f => f.id))
function readFormatParam(value: unknown): ExportFormatId {
  return typeof value === 'string' && formatIds.has(value) ? (value as ExportFormatId) : 'yayoi'
}

function readServiceQuery(value: unknown): ServiceId | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  return isServiceId(raw) ? raw : undefined
}

function readServiceFilterQuery(value: unknown): ServiceId | 'all' {
  const raw = Array.isArray(value) ? value[0] : value
  return isServiceId(raw) ? raw : 'all'
}

const importViewProps = ({ params, query }: RouteLocationNormalizedLoaded) => ({
  year: Number(params.year),
  initialService: readServiceQuery(query.service),
  month: resolveViewingMonthParam(query.month ?? query.months),
  openImport: query.import === 'open',
  openServices: query.services === 'open',
})

const ledgerInspectorProps = ({ params, query }: RouteLocationNormalizedLoaded) => {
  const rawTab = Array.isArray(query.tab) ? query.tab[0] : query.tab
  return {
    year: Number(params.year),
    initialTab: rawTab === 'general' ? ('general' as const) : ('journal' as const),
    month: resolveViewingMonthParam(query.month ?? query.months),
    serviceFilter: readServiceFilterQuery(query.service),
  }
}

const reviewViewProps = ({ params, query }: RouteLocationNormalizedLoaded) => {
  const rawTab = Array.isArray(query.tab) ? query.tab[0] : query.tab
  const rawSvc = Array.isArray(query.service) ? query.service[0] : query.service
  return {
    year: Number(params.year),
    initialTab: rawTab === 'bank' ? ('bank' as const) : ('trial-balance' as const),
    initialService: isServiceId(rawSvc) ? rawSvc : defaultServiceId,
  }
}

const exportViewProps = ({ params, query }: RouteLocationNormalizedLoaded) => {
  const rawFmt = Array.isArray(query.format) ? query.format[0] : query.format
  return {
    year: Number(params.year),
    initialFormat: typeof rawFmt === 'string' && formatIds.has(rawFmt) ? (rawFmt as ExportFormatId) : undefined,
  }
}

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    // 初回オンボーディング（年度作成済み時は /:year/import へ自動リダイレクト）
    { path: '/', name: 'home', component: OnboardingView },

    // 下段補助ツール（年度・バックアップ）
    { path: '/years', name: 'years', component: YearManagementView },

    // 上段本流 4 ステップ（ロックなしパイプライン）
    {
      path: `${yearPath}/import`,
      name: 'import',
      component: ImportView,
      props: importViewProps,
    },
    {
      path: `${yearPath}/settings`,
      name: 'settings',
      component: LedgerSettingsView,
      props: route => ({ year: Number(route.params.year) }),
    },
    {
      path: `${yearPath}/review`,
      name: 'review',
      component: ReviewView,
      props: reviewViewProps,
    },
    {
      path: `${yearPath}/export`,
      name: 'export',
      component: ExportView,
      props: exportViewProps,
    },

    // 下段補助ツール（年度別）
    {
      path: `${yearPath}/custom-journal`,
      name: 'custom-journal',
      component: CustomJournalView,
      props: route => ({ year: Number(route.params.year) }),
    },
    {
      path: `${yearPath}/ledger`,
      name: 'ledger',
      component: LedgerInspectorView,
      props: ledgerInspectorProps,
      meta: { listWorkspace: true },
    },

    // 旧 URL 後方互換リダイレクト
    {
      path: `${yearPath}/tax-filing`,
      redirect: to => ({ name: 'import', params: { year: to.params.year } }),
    },
    {
      path: `${yearPath}/records/settings`,
      redirect: to => ({ name: 'import', params: { year: to.params.year }, query: { services: 'open' } }),
    },
    {
      path: `${legacyServicePath}/records`,
      redirect: to => ({
        name: 'import',
        params: { year: to.params.year },
        query: { ...to.query, service: isServiceId(to.params.service) ? to.params.service : defaultServiceId },
      }),
    },
    {
      path: `${legacyServicePath}/import`,
      redirect: to => ({
        name: 'import',
        params: { year: to.params.year },
        query: { service: isServiceId(to.params.service) ? to.params.service : defaultServiceId, import: 'open' },
      }),
    },
    {
      path: legacyServicePath,
      redirect: to => ({
        name: 'import',
        params: { year: to.params.year },
        query: { service: isServiceId(to.params.service) ? to.params.service : defaultServiceId },
      }),
    },
    {
      path: `${legacyServicePath}/settings`,
      redirect: to => ({ name: 'settings', params: { year: to.params.year } }),
    },
    {
      path: `${legacyServicePath}/ledger/journal`,
      redirect: to => ({
        name: 'ledger',
        params: { year: to.params.year },
        query: { ...to.query, tab: 'journal', service: isServiceId(to.params.service) ? to.params.service : undefined },
      }),
    },
    {
      path: `${legacyServicePath}/ledger/general`,
      redirect: to => ({
        name: 'ledger',
        params: { year: to.params.year },
        query: { ...to.query, tab: 'general', service: isServiceId(to.params.service) ? to.params.service : undefined },
      }),
    },
    {
      path: `${yearPath}/records`,
      redirect: to => ({ name: 'import', params: { year: to.params.year } }),
    },
    {
      path: `${yearPath}/records/import`,
      redirect: to => ({ name: 'import', params: { year: to.params.year }, query: { import: 'open' } }),
    },
    {
      path: `${yearPath}/records/period`,
      redirect: to => ({ name: 'import', params: { year: to.params.year } }),
    },
    {
      path: `${yearPath}/ledger/settings`,
      redirect: to => ({ name: 'settings', params: { year: to.params.year } }),
    },
    {
      path: `${yearPath}/ledger/journal`,
      redirect: to => ({ name: 'ledger', params: { year: to.params.year }, query: { ...to.query, tab: 'journal' } }),
    },
    {
      path: `${yearPath}/ledger/general`,
      redirect: to => ({ name: 'ledger', params: { year: to.params.year }, query: { ...to.query, tab: 'general' } }),
    },
    {
      path: `${yearPath}/ledger/period`,
      redirect: to => ({ name: 'ledger', params: { year: to.params.year }, query: { ...to.query, tab: 'journal' } }),
    },
    {
      path: `${yearPath}/ledger/trial-balance`,
      redirect: to => ({ name: 'review', params: { year: to.params.year }, query: { ...to.query, tab: 'trial-balance' } }),
    },
    {
      path: `${yearPath}/ledger/edge-cases`,
      redirect: to => ({ name: 'review', params: { year: to.params.year }, query: { ...to.query, tab: 'trial-balance' } }),
    },
    {
      path: `${yearPath}/bank`,
      redirect: to => ({ name: 'review', params: { year: to.params.year }, query: { tab: 'bank' } }),
    },
    {
      path: `${yearPath}/export/settings`,
      redirect: to => ({ name: 'export', params: { year: to.params.year } }),
    },
    {
      path: `${yearPath}/export/period`,
      redirect: to => ({ name: 'export', params: { year: to.params.year } }),
    },
    {
      path: `${yearPath}/export/software/:format`,
      redirect: to => ({
        name: 'export',
        params: { year: to.params.year },
        query: { format: readFormatParam(to.params.format) },
      }),
    },
    {
      path: `${yearPath}/export/software/:format/settings`,
      redirect: to => ({
        name: 'export',
        params: { year: to.params.year },
        query: { format: readFormatParam(to.params.format) },
      }),
    },
    {
      path: `${yearPath}/export/custom-journal`,
      redirect: to => ({ name: 'custom-journal', params: { year: to.params.year } }),
    },

    { path: '/:pathMatch(.*)*', redirect: { name: 'home' } },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach((to) => {
  const store = useYearsStore()
  const routeName = typeof to.name === 'string' ? to.name : ''

  if (routeName === 'home' && store.years.list.length > 0) {
    const targetYear =
      store.years.selected !== null && store.years.list.includes(store.years.selected)
        ? store.years.selected
        : store.years.list[0]
    void store.selectYear(targetYear)
    return { name: 'import', params: { year: targetYear } }
  }

  if (!yearRoutes.has(routeName)) return
  const targetYear = Number(to.params.year)
  if (!store.years.list.includes(targetYear)) return { name: 'home' }
  void store.selectYear(targetYear)
})
