<script setup lang="ts">
// 每月比較的一張表（2026-12-23）：一列一個項目、一欄一個月，最近的月份在最前面。
// 原本一列一個月、十幾個項目橫著排：要比的是同一個項目在兩個月的數字，上下隔著看不出來，手機上也只看得到前四欄。
// 月份多了往右捲，項目名稱黏在左邊。
export interface MonthColumn { key: string; label: string; note?: string }
/** aside：接在數字右邊、淡一階的補充（占比、每天幾次），整欄對齊；note：數字下面另起一行（比去年）。 */
export interface MonthCell { text: string; aside?: string; note?: string; quiet?: boolean }
export interface MonthRow { key: string; label: string; hint?: string; cells: readonly MonthCell[] }

// asideWidth：補充那一格留多寬（最長的那一種寫法），數字的個位數才對得成一直線。
// stacked：補充比較長的表，手機上改放到數字下面，兩個月才並排得下。
defineProps<{ caption: string; heading: string; months: readonly MonthColumn[]; rows: readonly MonthRow[]; asideWidth: string; stacked?: boolean }>()
</script>

<template>
  <div class="monthly-table" :class="{ 'is-stacked': stacked }" role="region" tabindex="0" :aria-label="`${caption}（可左右捲動）`" :style="{ '--aside': asideWidth }">
    <table>
      <thead>
        <tr>
          <th scope="col">{{ heading }}</th>
          <th v-for="month in months" :key="month.key" scope="col" class="num" :data-month="month.key">{{ month.label }}<span v-if="month.note" class="monthly-table__note">{{ month.note }}</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key" :data-row="row.key">
          <th scope="row">{{ row.label }}<span v-if="row.hint" class="monthly-table__hint">{{ row.hint }}</span></th>
          <td v-for="(cell, index) in row.cells" :key="months[index]!.key" class="num" :class="{ 'is-quiet': cell.quiet }" :data-month="months[index]!.key">
            {{ cell.text }}<span class="monthly-table__aside">{{ cell.aside }}</span>
            <span v-if="cell.note" class="monthly-table__note">{{ cell.note }}</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.monthly-table {
  overflow-x: auto;
}

.monthly-table table {
  width: 100%;
  border-collapse: collapse;
}

.monthly-table th,
.monthly-table td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: left;
  vertical-align: top;
  white-space: nowrap;
}

.monthly-table thead th {
  background: var(--surface-2);
  color: var(--ink-2);
  font-weight: 500;
}

/* 往右捲時項目名稱留在原位；底色要自己鋪，不然會和後面的數字疊在一起。 */
.monthly-table th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
}

.monthly-table tbody th {
  background: var(--surface);
}

.monthly-table tbody tr {
  transition: background-color 120ms var(--ease-out);
}

.monthly-table tbody tr:hover,
.monthly-table tbody tr:hover th {
  background: var(--surface-2);
}

.monthly-table .num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.monthly-table__hint {
  margin-left: 6px;
  font-size: var(--text-sm);
  color: var(--ink-3);
}

.monthly-table__aside {
  display: inline-block;
  min-width: var(--aside);
  margin-left: 6px;
  font-size: var(--text-sm);
  color: var(--ink-3);
}

.monthly-table__note {
  display: block;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--ink-3);
}

.is-quiet {
  color: var(--ink-3);
}

@media (max-width: 720px) {
  .monthly-table th,
  .monthly-table td {
    padding: 9px 8px;
  }

  .monthly-table th:first-child {
    padding-left: 0;
  }

  .monthly-table thead th:first-child {
    padding-left: 8px;
  }

  .is-stacked .monthly-table__aside {
    display: block;
    min-width: 0;
    margin-left: 0;
    font-size: var(--text-xs);
  }

  .is-stacked .monthly-table__aside:empty {
    display: none;
  }
}
</style>
