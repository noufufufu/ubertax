<script setup lang="ts">
import { ref } from 'vue'
import changelogData from '../changelog.json'
import type { ChangelogEntry } from '../composables/useAppUpdate.ts'
import { APP_VERSION } from '../storage/appStorage.ts'
import SegmentedTabs, { type SegmentedTabOption } from './SegmentedTabs.vue'
import HomeBrand from './home/HomeBrand.vue'

type LegalTab = 'about' | 'changelog' | 'terms'

const REPO_URL = 'https://github.com/noufufufu/ubertax'
const ISSUES_URL = `${REPO_URL}/issues`
const changelog = changelogData as readonly ChangelogEntry[]
const latestUpdateDate = changelog[0]?.date ?? null

const dialogEl = ref<HTMLDialogElement | null>(null)
const activeTab = ref<LegalTab>('about')

const tabOptions: readonly SegmentedTabOption<LegalTab>[] = [
  { value: 'about', label: 'このアプリについて' },
  { value: 'changelog', label: '更新履歴' },
  { value: 'terms', label: '免責事項' },
]

function openDialog(tab: LegalTab): void {
  activeTab.value = tab
  dialogEl.value?.showModal()
}

function closeDialog(): void {
  dialogEl.value?.close()
}

function onDialogClick(event: MouseEvent): void {
  if (event.target === dialogEl.value) {
    closeDialog()
  }
}
</script>

<template>
  <footer class="app-footer" aria-label="アプリ情報・免責事項・リンク">
    <nav class="app-footer-links" aria-label="フッターナビゲーション">
      <button type="button" class="footer-link" @click="openDialog('about')">
        このアプリについて
      </button>
      <span class="footer-sep" aria-hidden="true">/</span>
      <button type="button" class="footer-link" @click="openDialog('changelog')">
        更新履歴
      </button>
      <span class="footer-sep" aria-hidden="true">/</span>
      <button type="button" class="footer-link" @click="openDialog('terms')">
        免責事項
      </button>
      <span class="footer-sep" aria-hidden="true">/</span>
      <a
        class="footer-link"
        :href="ISSUES_URL"
        target="_blank"
        rel="noopener noreferrer"
      >
        改善要望・不具合報告 (GitHub) ↗
      </a>
    </nav>
  </footer>

  <dialog
    ref="dialogEl"
    class="legal-dialog"
    aria-labelledby="legal-dialog-title"
    @click="onDialogClick"
  >
    <div class="legal-dialog-inner">
      <header class="legal-dialog-head">
        <div class="legal-dialog-tabs">
          <h2 id="legal-dialog-title" class="sr-only">
            {{
              activeTab === 'about'
                ? 'このアプリについて'
                : activeTab === 'changelog'
                  ? '更新履歴'
                  : '免責事項'
            }}
          </h2>
          <SegmentedTabs
            v-model="activeTab"
            :options="tabOptions"
            label="情報タブの切り替え"
          />
        </div>
        <button type="button" class="mini-button" @click="closeDialog">閉じる</button>
      </header>

      <div class="legal-dialog-body">
        <section v-if="activeTab === 'about'" class="legal-section">
          <div class="about-brand-box">
            <HomeBrand variant="compact" heading-id="legal-about-heading" />
            <p class="about-lead">
              青色申告をするフードデリバリー配達員のための、帳簿作成＆会計ソフト連携ツールです。
              公式の期間精算明細から複式簿記の仕訳帳・試算表を自動生成し、主要4大ソフト向けの CSV へ一括変換できます。
            </p>
          </div>

          <div class="about-cards">
            <article class="about-card">
              <h3>公式の期間明細から複式簿記</h3>
              <p>Uber Eats（週明細 PDF）・出前館（半月支払通知書 PDF）・RocketNow（週次支払明細）に対応。現金相殺や銀行入金も自動で仕訳します。</p>
            </article>
            <article class="about-card">
              <h3>主要会計ソフトへ CSV 出力</h3>
              <p>やよいの青色申告 オンライン・freee・マネーフォワード・フリーウェイ経理 Lite の各インポート形式に検証付きで書き出せます。</p>
            </article>
            <article class="about-card">
              <h3>登録不要・JSON バックアップ</h3>
              <p>アカウント登録不要ですぐに使え、作成した帳簿は年度ごとの JSON ファイルとして書き出し・復元できます。</p>
            </article>
          </div>

          <dl class="about-meta-list">
            <div>
              <dt>バージョン</dt>
              <dd>
                {{ APP_VERSION }}
                <span v-if="latestUpdateDate">（最終更新 {{ latestUpdateDate }}）</span>
              </dd>
            </div>
            <div>
              <dt>ソースコード・改善要望</dt>
              <dd>
                <a class="text-link inline-link" :href="REPO_URL" target="_blank" rel="noopener noreferrer">
                  GitHub (noufufufu/ubertax) ↗
                </a>
                ／
                <a class="text-link inline-link" :href="ISSUES_URL" target="_blank" rel="noopener noreferrer">
                  Issues で要望・バグを送る ↗
                </a>
              </dd>
            </div>
          </dl>
        </section>

        <section v-else-if="activeTab === 'changelog'" class="legal-section changelog-list">
          <article v-for="entry in changelog" :key="entry.date" class="changelog-entry">
            <h3>{{ entry.date }}</h3>
            <ul>
              <li v-for="(item, idx) in entry.items" :key="idx">{{ item }}</li>
            </ul>
          </article>
        </section>

        <section v-else class="legal-section terms-list">
          <article class="terms-block">
            <h3>1. 税務・会計処理に関する免責</h3>
            <p>
              本アプリは、利用者ご自身が取り込んだ公式明細・入力値をもとに複式簿記の仕訳および会計ソフト用 CSV への変換を補助する計算ツールであり、
              税理士法に基づく税務相談・税務代理・個別の税務判断を提供するものではありません。
              最終的な確定申告・記帳内容の適法性および正確性は、利用者ご自身の責任においてご確認（必要に応じて税務署または税理士へご相談）ください。
            </p>
          </article>

          <article class="terms-block">
            <h3>2. データの保存とバックアップについて</h3>
            <p>
              本アプリに入力・取り込みされた売上明細や帳簿データは、お使いのブラウザ（<code>localStorage</code>）に保存されます。
              ブラウザのキャッシュ／サイトデータの削除、シークレットモードの終了、端末の故障・買い替え等によって保存データは消失します。
              必ず「年度・バックアップ」画面から定期的にバックアップファイル（JSON）を書き出して保管してください。
            </p>
          </article>

          <article class="terms-block">
            <h3>3. 非公式ツール・商標について</h3>
            <p>
              本アプリは個人開発プロジェクトであり、Uber Eats（Uber Technologies, Inc.）、出前館、RocketNow、ならびに弥生、freee、マネーフォワード、フリーウェイジャパンの各社とは一切提携・承認・関係のない非公式ツールです。各サービス名・製品名はそれぞれの権利者に帰属します。
            </p>
          </article>

          <article class="terms-block">
            <h3>4. 無保証および著作権</h3>
            <p>
              Copyright (c) 2026 noufufufu. All Rights Reserved.<br />
              本ソフトウェアは「現状のまま（AS IS）」で提供され、一切の保証を行いません。
              本アプリの利用または利用不能によって生じたいかなる直接的・間接的損害についても、作者は一切の責任を負いません。
            </p>
          </article>
        </section>
      </div>

      <footer class="legal-dialog-foot">
        <button type="button" class="button" @click="closeDialog">閉じる</button>
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.app-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: .35rem .85rem;
  padding: .45rem .5rem .15rem;
  border-top: 1px solid var(--line);
  font-size: var(--text-2xs);
  color: var(--muted);
}

.app-footer-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .35rem .5rem;
}

.footer-link {
  padding: .1rem .2rem;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: color 140ms ease;
}

.footer-link:hover {
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: .22em;
}

.footer-sep {
  color: var(--control-border);
  user-select: none;
}

.legal-dialog {
  width: min(94vw, 48rem);
  max-height: 88dvh;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-panel);
  background: var(--paper);
  color: var(--ink);
  box-shadow: 0 22px 54px -16px rgba(15, 23, 42, .35);
}

.legal-dialog::backdrop {
  background: rgba(15, 23, 42, .45);
}

.legal-dialog-inner {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  max-height: 88dvh;
}

.legal-dialog-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: .6rem;
  padding: .85rem 1.15rem;
  border-bottom: 1px solid var(--line);
}

.legal-dialog-tabs {
  min-width: 0;
}

.legal-dialog-body {
  overflow-y: auto;
  padding: 1.1rem 1.25rem;
}

.legal-section {
  display: grid;
  gap: 1rem;
}

.about-brand-box {
  display: grid;
  gap: .6rem;
}

.about-lead {
  margin: 0;
  line-height: 1.6;
  color: var(--ink);
}

.about-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12.5rem, 1fr));
  gap: .65rem;
}

.about-card {
  display: grid;
  align-content: start;
  gap: .3rem;
  padding: .8rem .95rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}

.about-card h3 {
  margin: 0;
  font-size: var(--text-base);
  font-weight: 800;
  color: var(--ink);
}

.about-card p {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--muted);
  line-height: 1.5;
}

.about-meta-list {
  display: grid;
  gap: .4rem;
  margin: 0;
  padding: .75rem .95rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  font-size: var(--text-xs);
}

.about-meta-list > div {
  display: flex;
  flex-wrap: wrap;
  gap: .25rem .75rem;
}

.about-meta-list dt {
  min-width: 8.5rem;
  font-weight: 700;
  color: var(--muted);
}

.about-meta-list dd {
  margin: 0;
  color: var(--ink);
}

.terms-list,
.changelog-list {
  gap: .85rem;
}

.terms-block,
.changelog-entry {
  display: grid;
  gap: .35rem;
  padding: .8rem .95rem;
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--surface-tint);
}

.terms-block h3,
.changelog-entry h3 {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 800;
  color: var(--ink);
}

.changelog-entry ul {
  margin: 0;
  padding-left: 1.2rem;
  display: grid;
  gap: .25rem;
  color: var(--ink-soft);
  line-height: 1.55;
}

.terms-block p {
  margin: 0;
  color: var(--ink-soft);
  line-height: 1.6;
}

.inline-link {
  min-height: auto;
  font-size: inherit;
}

.legal-dialog-foot {
  display: flex;
  justify-content: flex-end;
  padding: .75rem 1.15rem;
  border-top: 1px solid var(--line);
  background: var(--surface-tint);
}
</style>
