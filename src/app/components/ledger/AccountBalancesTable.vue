<script setup lang="ts">
import type { AccountBalanceRow, AccountId } from '../../../domain/ledger/index.ts'
import { formatMoney } from '../../../util/formatters.ts'

defineProps<{
  rows: readonly AccountBalanceRow[]
}>()

const emit = defineEmits<{
  openAccount: [id: AccountId]
}>()
</script>

<template>
  <div class="table-scroll" tabindex="0">
    <table class="sheet-table summary-table">
      <thead>
        <tr>
          <th class="sticky-col">勘定科目</th>
          <th>残高区分</th>
          <th class="amount">期首残高</th>
          <th class="amount">当期増減</th>
          <th class="amount">期末残高</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id">
          <td class="sticky-col">
            <button class="text-button" type="button" @click="emit('openAccount', row.id)">{{ row.name }}</button>
          </td>
          <td>{{ row.normalSide }}</td>
          <td class="amount">{{ formatMoney(row.opening) }}</td>
          <td class="amount">{{ formatMoney(row.netChange) }}</td>
          <td class="amount"><strong>{{ formatMoney(row.closing) }}</strong></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.table-scroll { flex: 1; overflow: auto; }
.summary-table th, .summary-table td { white-space: nowrap; }
.sticky-col { position: sticky; left: 0; background: var(--paper); z-index: 1; }
.summary-table tbody tr:hover td.sticky-col { background-color: var(--row-hover); }
.summary-table .text-button { min-height: auto; font-size: inherit; }
</style>
