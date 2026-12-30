<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { MAX_VALID_YEAR, MIN_VALID_YEAR, validateNewYear } from '../../stores/yearLifecycle.ts'
import { useYearsStore } from '../../stores/years.ts'
import HomeBrand from './HomeBrand.vue'

const emit = defineEmits<{
  created: [year: number]
}>()

const store = useYearsStore()
const onboardingYear = ref(new Date().getFullYear())
const creatingFirstYear = ref(false)
const createError = ref('')

async function createFirstYear(): Promise<void> {
  if (creatingFirstYear.value) return
  const year = Math.trunc(Number(onboardingYear.value))
  const validationError = validateNewYear(year, store.years.list)
  if (validationError) {
    createError.value = validationError
    return
  }

  creatingFirstYear.value = true
  createError.value = ''

  const runCreate = async () => {
    await store.createYear(year, null)
    emit('created', year)
    await nextTick()
  }

  try {
    const prefersReducedMotion = typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const startViewTransition = typeof document !== 'undefined'
      && typeof document.startViewTransition === 'function'
      ? document.startViewTransition.bind(document)
      : null

    if (startViewTransition && !prefersReducedMotion) {
      const transition = startViewTransition(runCreate)
      await transition.finished
    } else {
      await runCreate()
    }
  } catch (err) {
    console.error('[HomeOnboarding] createFirstYear failed:', err)
    createError.value = `${year}年度を作成できませんでした。`
  } finally {
    creatingFirstYear.value = false
  }
}
</script>

<template>
  <div class="onboarding-inner">
    <header class="onboarding-hero">
      <HomeBrand variant="hero" />
      <p class="onboarding-lead">
        青色申告をするフードデリバリー配達員のための、帳簿作成＆会計ソフト連携ツール。<br>
        公式の期間精算明細（Uber Eats 週次 PDF・出前館 支払通知書 PDF・RocketNow 支払明細書）から、仕訳帳・総勘定元帳・会計ソフト用 CSV をまとめて作成できます。
      </p>
    </header>

    <form class="ui-card main-frame onboarding-create-card" @submit.prevent="createFirstYear">
      <div class="onboarding-create-head">
        <h2 id="first-year-heading">最初の年度を作成してはじめる</h2>
        <p>申告・記帳する年度を選んでください。サービスや帳簿の細かな設定は後からいつでも変更できます。</p>
      </div>
      <div class="onboarding-create-row">
        <label class="onboarding-year-field" for="onboarding-year-input">
          <span class="sr-only">作成する年度</span>
          <input
            id="onboarding-year-input"
            v-model.number="onboardingYear"
            type="number"
            :min="MIN_VALID_YEAR"
            :max="MAX_VALID_YEAR"
            step="1"
            required
            :disabled="creatingFirstYear"
          >
          <span class="onboarding-year-suffix">年度</span>
        </label>
        <button class="button onboarding-submit" type="submit" :disabled="creatingFirstYear">
          {{ creatingFirstYear ? '作成中…' : `${onboardingYear}年度を作成してはじめる →` }}
        </button>
      </div>
      <p v-if="createError" class="error-text onboarding-error" role="alert">{{ createError }}</p>
    </form>

    <div class="onboarding-features" aria-label="主な機能">
      <article class="ui-card feature-card">
        <h3>公式の期間明細から複式簿記</h3>
        <p>Uber Eats（週明細 PDF）・出前館（半月支払通知書 PDF）・RocketNow（週次支払明細）を取り込むと、売上・現金相殺・銀行振込を自動で仕訳します。</p>
      </article>
      <article class="ui-card feature-card">
        <h3>主要会計ソフトへ CSV 出力</h3>
        <p>やよいの青色申告 オンライン・freee・マネーフォワード・フリーウェイ経理のインポート形式で検証・書き出しできます。</p>
      </article>
      <article class="ui-card feature-card">
        <h3>登録不要・JSON バックアップ</h3>
        <p>アカウント登録不要ですぐに始められ、作成した帳簿は年度ごとにブラウザへ保存・JSON ファイルで書き出しできます。</p>
      </article>
    </div>
  </div>
</template>

<style scoped>
.onboarding-inner {
  width: min(100%, 48rem);
  display: grid;
  gap: 1.5rem;
  padding-block: clamp(1.5rem, 6vh, 3.5rem) 3rem;
}
.onboarding-hero {
  display: grid;
  justify-items: center;
  text-align: center;
  gap: .85rem;
}
.onboarding-lead {
  margin: 0;
  max-width: 38rem;
  color: var(--ink);
  font-size: var(--text-md);
  line-height: 1.7;
}
.onboarding-create-card {
  view-transition-name: home-onboarding-card;
  display: grid;
  gap: .9rem;
  padding: clamp(1.15rem, 3vw, 1.55rem);
}
.onboarding-create-head {
  display: grid;
  gap: .25rem;
}
.onboarding-create-head h2 {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 800;
  color: var(--ink);
}
.onboarding-create-head p {
  margin: 0;
  color: var(--muted);
  line-height: 1.55;
}
.onboarding-create-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .65rem .85rem;
}
.onboarding-year-field {
  display: inline-flex;
  align-items: center;
  gap: .45rem;
}
.onboarding-year-field input {
  width: 6.5rem;
  min-height: 2.6rem;
  padding: .35rem .85rem;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-pill);
  background: var(--paper);
  color: var(--ink);
  font-size: 1.25rem;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.onboarding-year-suffix {
  font-size: var(--text-md);
  font-weight: 700;
  color: var(--muted);
}
.onboarding-submit {
  min-height: 2.6rem;
  padding: .45rem 1.2rem;
  font-size: var(--text-md);
}
.onboarding-error {
  margin: 0;
}
.onboarding-features {
  view-transition-name: home-onboarding-features;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(13.5rem, 1fr));
  gap: .85rem;
}
.feature-card {
  display: grid;
  align-content: start;
  gap: .35rem;
  padding: .95rem 1.05rem;
}
.feature-card h3 {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 800;
  color: var(--ink);
}
.feature-card p {
  margin: 0;
  color: var(--muted);
  line-height: 1.55;
}
</style>
