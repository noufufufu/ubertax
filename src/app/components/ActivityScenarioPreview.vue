<script setup lang="ts">
import { computed } from 'vue'
import {
  groupScenariosByActivity,
  type ActivityScenarioCase,
  type ScenarioEntryRole,
} from '../../domain/scenarios.ts'
import type { LedgerAccountsMap, PostingLine } from '../../domain/ledger/index.ts'
import { formatMoney } from '../../util/formatters.ts'

const props = withDefaults(defineProps<{
  cases: readonly ActivityScenarioCase[]
  accounts: LedgerAccountsMap
  title?: string
  description?: string
}>(), {
  title: '仕訳パターンプレビュー（Activity / 前提 / 境界）',
  description: '現在の設定で、各取引シナリオから生成される一連の仕訳を確認できます。',
})

const groups = computed(() => groupScenariosByActivity(props.cases))

function accountName(accountId: PostingLine['account']): string {
  return props.accounts[accountId]?.name ?? accountId
}

function roleLabel(role: ScenarioEntryRole): string {
  switch (role) {
    case 'premise': return '前提'
    case 'current': return '今回'
    case 'closing': return '週締め'
  }
}
</script>

<template>
  <section class="scenario-preview" aria-label="仕訳パターンプレビュー">
    <header class="preview-header">
      <div>
        <h3 class="preview-title">{{ title }}</h3>
        <p class="preview-desc">{{ description }}</p>
      </div>
      <span class="status-pill muted">{{ groups.length }} Activity ／ {{ cases.length }} ケース</span>
    </header>

    <div v-for="group in groups" :key="group.activity" class="activity-group">
      <h4 class="activity-heading">{{ group.activity }}</h4>

      <div class="case-list">
        <article v-for="item in group.cases" :key="item.id" class="case-card">
          <header class="case-header">
            <span class="case-tag premise">前提: {{ item.premise }}</span>
            <span class="case-tag boundary">境界: {{ item.boundary }}</span>
          </header>

          <div class="case-table-wrap">
            <table class="case-table">
              <colgroup>
                <col class="col-role">
                <col class="col-side">
                <col class="col-side">
                <col class="col-desc">
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">区分</th>
                  <th scope="col">借方</th>
                  <th scope="col">貸方</th>
                  <th scope="col">摘要</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, idx) in item.rows"
                  :key="`${item.id}-${idx}`"
                  :class="`row-${row.role}`"
                >
                  <td>
                    <span class="role-pill" :class="row.role">{{ roleLabel(row.role) }}</span>
                  </td>
                  <td>
                    <div v-for="(line, i) in row.entry.debit" :key="i" class="posting-line">
                      <span>{{ accountName(line.account) }}</span>
                      <span class="mono">{{ formatMoney(line.amount) }}円</span>
                    </div>
                  </td>
                  <td>
                    <div v-for="(line, i) in row.entry.credit" :key="i" class="posting-line">
                      <span>{{ accountName(line.account) }}</span>
                      <span class="mono">{{ formatMoney(line.amount) }}円</span>
                    </div>
                  </td>
                  <td class="desc-col" :title="row.entry.description">{{ row.entry.description }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.scenario-preview {
  display: grid;
  gap: 1rem;
}
.preview-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: .5rem 1rem;
}
.preview-title {
  margin: 0;
  font-size: var(--text-md);
}
.preview-desc {
  margin: .15rem 0 0;
  color: var(--muted);
}
.activity-group {
  display: grid;
  gap: .5rem;
}
.activity-heading {
  margin: 0;
  padding-inline-start: .55rem;
  border-inline-start: 3px solid var(--accent);
  color: var(--ink);
}
.case-list {
  display: grid;
  gap: .55rem;
}
.case-card {
  border: 1px solid var(--line);
  border-radius: var(--radius-control);
  background: var(--paper);
  padding: .6rem .75rem;
  display: grid;
  gap: .45rem;
}
.case-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .4rem .6rem;
}
.case-tag {
  display: inline-flex;
  align-items: center;
  padding: .1rem .5rem;
  border-radius: 999px;
  font-weight: 600;
}
.case-tag.premise {
  background: var(--surface-subtle);
  color: var(--muted);
  border: 1px solid var(--line);
}
.case-tag.boundary {
  background: var(--accent-soft);
  color: var(--accent-dark);
}
.case-table-wrap {
  overflow-x: auto;
}
.case-table {
  table-layout: fixed;
  width: max(100%, 46rem);
  border-collapse: collapse;
}
.col-role {
  width: 4.5rem;
}
.col-side {
  width: 13.5rem;
}
.col-desc {
  width: auto;
}
.case-table th,
.case-table td {
  padding: .3rem .5rem;
  border-top: 1px solid var(--line);
  text-align: start;
  vertical-align: top;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.case-table thead th {
  border-top: 0;
  color: var(--muted);
  font-size: var(--text-xs);
  font-weight: 600;
}
.row-premise {
  background: color-mix(in srgb, var(--surface-subtle) 65%, var(--paper));
  color: var(--muted);
}
.role-pill {
  display: inline-block;
  padding: .05rem .35rem;
  border-radius: .25rem;
  font-size: var(--text-2xs);
  font-weight: 700;
}
.role-pill.premise {
  background: var(--paper);
  border: 1px solid var(--line);
  color: var(--muted);
}
.role-pill.current {
  background: var(--accent-soft);
  color: var(--accent-dark);
}
.role-pill.closing {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent-dark);
}
.posting-line {
  display: flex;
  justify-content: space-between;
  gap: .75rem;
  white-space: nowrap;
}
.desc-col {
  color: var(--muted);
}
.mono {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
