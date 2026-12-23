<script setup lang="ts">
import { computed } from 'vue'
import type { AdmissionsProgressCampuses, ProgressCampusRow } from '../../../api/types'
import { campusLabel } from '../../../api/labels'
import { taipeiToday } from '../../../admissions/academic'
import { gapText, termName } from '../../../admissions/progressText'
import { notifyError } from '../../../composables/notify'
import { PHONE_ON_SCREEN, useNarrowScreen } from '../../../composables/useNarrowScreen'
import { buildCsv, csvFilename, downloadCsv } from '../../../utils/csv'

// 各校招生進度（2026-12-23）：一眼看出哪一校要幫忙。招生進度的右下角放精簡版，五校比較放完整版（多參觀到註冊、
// 預估與目標、合計列、匯出）。五校都看下一個 8 月入學的那一屆，才比得起；「離目標」沒設目標或沒用編班表的寫原因，不寫 0。
// 按校名換到那一校的招生進度。手機上完整版也只留精簡版那幾欄（離目標、該聯絡不能被切到右邊看不到），其餘在匯出檔裡。
const props = withDefaults(defineProps<{ data: AdmissionsProgressCampuses; full?: boolean; title?: string; current?: string }>(), { full: false, title: '', current: '' })
const narrow = useNarrowScreen(PHONE_ON_SCREEN)
const wide = computed(() => props.full && !narrow.value)

const term = computed(() => termName(props.data.term))
const gapCell = (row: ProgressCampusRow) => {
  if (!row.seats) return { text: '沒用編班表', known: false }
  const text = gapText(row.seats.gap)
  return text ? { text, known: true } : { text: '沒設目標', known: false }
}
const change = (row: ProgressCampusRow, key: 'visits' | 'deposits') => (row.comparable ? `前 ${props.data.days} 天 ${row[key].previous}` : '')

const totals = computed(() => {
  const sum = (pick: (row: ProgressCampusRow) => number) => props.data.rows.reduce((total, row) => total + pick(row), 0)
  // 合計的缺額只加有目標的學校，並寫出是幾校的。
  const withGap = props.data.rows.filter((row) => row.seats?.gap != null)
  return {
    visits: sum((row) => row.visits.current),
    deposits: sum((row) => row.deposits.current),
    intakeVisits: sum((row) => row.intake.visits),
    intakeOpen: sum((row) => row.intake.open),
    intakeDeposits: sum((row) => row.intake.deposits),
    enrolled: sum((row) => row.intake.enrolled),
    gap: withGap.length ? withGap.reduce((total, row) => total + (row.seats?.gap ?? 0), 0) : null,
    gapCampuses: withGap.length,
    contact: sum((row) => row.contact),
    unmarked: sum((row) => row.unmarked),
  }
})

const campusLink = (key: string) => ({ path: '/admissions-stats', query: { campus: key } })
const contactTo = (key: string) => ({ path: '/admissions-stats', query: { campus: key, sub: 'nodeposit' } })

function exportCsv() {
  const { days } = props.data
  const headers = [
    '校區', `近 ${days} 天參觀`, `前 ${days} 天參觀`, `近 ${days} 天收到預繳`, `前 ${days} 天收到預繳`,
    `${term.value}參觀`, `${term.value}還在考慮`, `${term.value}預繳`, `${term.value}註冊`, `${term.value}預估`, `${term.value}目標`, `${term.value}離目標`,
    '該聯絡的家長', '待標記到場',
  ]
  const rows = props.data.rows.map((row) => [
    campusLabel(row.campus_key), row.visits.current, row.comparable ? row.visits.previous : '', row.deposits.current, row.comparable ? row.deposits.previous : '',
    row.intake.visits, row.intake.open, row.intake.deposits, row.intake.enrolled, row.seats?.estimate ?? '', row.seats?.target ?? '', row.seats?.gap ?? '',
    row.contact, row.unmarked,
  ])
  try {
    downloadCsv(csvFilename('招生統計', '各校招生進度', taipeiToday()), buildCsv(headers, rows))
  } catch {
    notifyError('匯出失敗，請再試一次。')
  }
}
</script>

<template>
  <div class="campuses" :class="{ 'campuses--full': full }">
    <div v-if="full" class="campuses__head">
      <h3>{{ title }}</h3>
      <el-button size="small" text data-test="campus-progress-csv" :aria-label="`把「${title}」匯出 CSV`" @click="exportCsv">匯出 CSV</el-button>
    </div>
    <div class="campuses__scroll" :role="full ? 'region' : undefined" :tabindex="full ? 0 : undefined" :aria-label="full ? `${title}（可左右捲動）` : undefined">
      <table class="campuses__table" data-test="campus-progress">
        <thead>
          <tr v-if="wide" class="campuses__groups">
            <td />
            <th scope="colgroup" colspan="2">近 {{ data.days }} 天</th>
            <th scope="colgroup" colspan="5">{{ term }}入學</th>
            <th scope="colgroup" colspan="2">要處理的</th>
          </tr>
          <tr>
            <th scope="col">校區</th>
            <th scope="col" class="num is-first">{{ wide ? '參觀' : `近 ${data.days} 天參觀` }}</th>
            <th scope="col" class="num">收到<wbr>預繳</th>
            <template v-if="wide">
              <th scope="col" class="num is-first">參觀</th>
              <th scope="col" class="num">還在<wbr>考慮</th>
              <th scope="col" class="num">預繳</th>
              <th scope="col" class="num">註冊</th>
            </template>
            <th scope="col" class="num">{{ wide ? '離目標' : `${term}離目標` }}</th>
            <th scope="col" class="num is-first">該聯絡</th>
            <th v-if="wide" scope="col" class="num">待標記<wbr>到場</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in data.rows" :key="row.campus_key" :class="{ 'is-current': !full && row.campus_key === current }">
            <th scope="row"><router-link v-if="full || row.campus_key !== current" class="campuses__link" :to="campusLink(row.campus_key)">{{ campusLabel(row.campus_key) }}</router-link><template v-else>{{ campusLabel(row.campus_key) }}</template></th>
            <td class="num is-first">{{ row.visits.current }}<small v-if="wide && change(row, 'visits')">{{ change(row, 'visits') }}</small></td>
            <td class="num">{{ row.deposits.current }}<small v-if="wide && change(row, 'deposits')">{{ change(row, 'deposits') }}</small></td>
            <template v-if="wide">
              <td class="num is-first">{{ row.intake.visits }}</td>
              <td class="num">{{ row.intake.open }}</td>
              <td class="num">{{ row.intake.deposits }}</td>
              <td class="num">{{ row.intake.enrolled }}</td>
            </template>
            <td class="num" :class="{ 'campuses__quiet': !gapCell(row).known }">
              <strong v-if="gapCell(row).known">{{ gapCell(row).text }}</strong><template v-else>{{ gapCell(row).text }}</template>
              <small v-if="wide && row.seats">預估 {{ row.seats.estimate }}<template v-if="row.seats.target !== null">／目標 {{ row.seats.target }}</template></small>
              <small v-else-if="!wide">預繳 {{ row.intake.deposits }}</small>
            </td>
            <td class="num is-first"><router-link v-if="row.contact" class="campuses__link" :to="contactTo(row.campus_key)" :aria-label="`${campusLabel(row.campus_key)}該聯絡的 ${row.contact} 位，看名單`">{{ row.contact }}</router-link><template v-else>0</template></td>
            <td v-if="wide" class="num">{{ row.unmarked }}</td>
          </tr>
        </tbody>
        <tfoot v-if="full && data.rows.length > 1">
          <tr>
            <th scope="row">合計</th>
            <td class="num is-first">{{ totals.visits }}</td>
            <td class="num">{{ totals.deposits }}</td>
            <template v-if="wide">
              <td class="num is-first">{{ totals.intakeVisits }}</td>
              <td class="num">{{ totals.intakeOpen }}</td>
              <td class="num">{{ totals.intakeDeposits }}</td>
              <td class="num">{{ totals.enrolled }}</td>
            </template>
            <td class="num"><template v-if="gapText(totals.gap)">{{ gapText(totals.gap) }}<small v-if="totals.gapCampuses < data.rows.length">有目標的 {{ totals.gapCampuses }} 校</small></template></td>
            <td class="num is-first">{{ totals.contact }}</td>
            <td v-if="wide" class="num">{{ totals.unmarked }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>

<style scoped>
.campuses__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.campuses__head h3 {
  font-size: var(--text-md);
}

.campuses--full .campuses__scroll {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.campuses__table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.campuses__table th,
.campuses__table td {
  padding: 8px 0 8px 12px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: left;
}

.campuses__table th:first-child {
  padding-left: 0;
  white-space: nowrap;
}

.campuses__table .num {
  text-align: right;
  white-space: nowrap;
}

.campuses__table thead th {
  font-size: var(--text-sm);
  color: var(--ink-3);
  vertical-align: bottom;
}

.campuses__table thead th.num {
  white-space: normal;
  word-break: keep-all;
}

.campuses__table strong {
  font-weight: 600;
}

.campuses__table small {
  display: block;
  font-size: var(--text-xs);
  color: var(--ink-3);
}

.campuses__quiet {
  font-size: var(--text-sm);
  color: var(--ink-3);
}

.campuses:not(.campuses--full) .campuses__table tbody tr:last-child > * {
  border-bottom: 0;
}

/* 現在看的這一校：字重分得出來就好，不塗底。 */
.is-current > * {
  font-weight: 600;
}

.campuses--full .campuses__table th,
.campuses--full .campuses__table td {
  padding: 8px 14px;
}

.campuses--full .campuses__table thead > tr > * {
  background: var(--surface-2);
  color: var(--ink-2);
  font-weight: 600;
}

.campuses--full .campuses__groups > * {
  padding-bottom: 0;
  border-bottom: 0;
  text-align: center;
}

/* 三組數字之間一條細線：近 30 天發生的、那一屆招到哪裡、要處理的，是三件不同的事。 */
.campuses--full .campuses__groups > th,
.campuses--full .campuses__groups ~ tr > .is-first,
.campuses--full tbody .is-first,
.campuses--full tfoot .is-first {
  border-left: 1px solid var(--line);
}

.campuses--full .campuses__table th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--surface);
}

.campuses--full .campuses__table thead th:first-child {
  background: var(--surface-2);
}

.campuses--full tfoot > tr > * {
  border-bottom: 0;
  font-weight: 600;
}

@media (max-width: 720px) {
  .campuses--full .campuses__table th,
  .campuses--full .campuses__table td {
    padding: 8px 10px;
  }

  /* 校名與該聯絡幾位在手機上只有十幾 px 寬高：連結撐滿整格，手指按得到。 */
  .campuses__link {
    display: flex;
    align-items: center;
    min-width: 44px;
    min-height: 44px;
    margin-block: -8px;
  }

  td .campuses__link {
    justify-content: flex-end;
    margin-left: -12px;
    padding-left: 12px;
  }
}
</style>
