<script setup lang="ts">
import type { JournalIssue } from '../../domain/ledger/index.ts'
import { formatMoney } from '../../util/formatters.ts'

defineProps<{
  issues: readonly JournalIssue[]
}>()
</script>

<template>
  <details v-if="issues.length" class="ledger-issues">
    <summary>年度内に要確認の項目が{{ formatMoney(issues.length) }}件あります。表示残高は暫定です。</summary>
    <ul>
      <li v-for="(issue, index) in issues" :key="`${issue.recordId ?? 'issue'}-${index}`">
        <time v-if="issue.date" :datetime="issue.date">{{ issue.date }}</time>
        <span v-if="issue.recordId">取引ID {{ issue.recordId }}</span>
        {{ issue.message }}
      </li>
    </ul>
  </details>
</template>

<style scoped>
.ledger-issues {
  margin: 0;
  padding: .6rem .65rem;
  border-top: 1px solid var(--line);
  background: var(--warning-bg);
  color: var(--warning-text);
  font-size: var(--text-md);
}
.ledger-issues summary { cursor: pointer; }
.ledger-issues ul { max-block-size: min(10rem, 22dvh); overflow: auto; }
.ledger-issues li { overflow-wrap: anywhere; }
</style>
