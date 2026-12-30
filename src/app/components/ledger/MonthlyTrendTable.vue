<script setup lang="ts">
import type { AccountId, MonthlyBalanceTrendRow } from '../../../domain/ledger/index.ts'
import { formatMoney } from '../../../util/formatters.ts'
import { calendarMonths } from '../../../util/periods.ts'

defineProps<{
  rows: readonly MonthlyBalanceTrendRow[]
}>()

const emit = defineEmits<{
  openAccount: [id: AccountId]
}>()
</script>

<template>
  <div class="table-scroll" tabindex="0">
    <table class="sheet-table trend-table">
      <thead>
        <tr>
          <th class="sticky-col">勘定科目</th>
          <th class="amount">期首</th>
          <th v-for="m in calendarMonths" :key="m" class="amount">{{ m }}月</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id">
          <td class="sticky-col">
            <button class="text-button" type="button" @click="emit('openAccount', row.id)">{{ row.name }}</button>
          </td>
          <td class="amount">{{ formatMoney(row.opening) }}</td>
          <td v-for="(val, idx) in row.months" :key="idx" class="amount">{{ formatMoney(val) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.table-scroll { flex: 1; overflow: auto; }
.trend-table th, .trend-table td { white-space: nowrap; }
.sticky-col { position: sticky; left: 0; background: var(--paper); z-index: 1; }
.trend-table tbody tr:hover td.sticky-col { background-color: var(--row-hover); }
.trend-table .text-button { min-height: auto; font-size: inherit; }
</style>
