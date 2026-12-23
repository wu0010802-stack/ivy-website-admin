<script setup lang="ts">
import { computed, ref } from 'vue'
import { getStats } from '../../../api/admissions'
import { campusLabel } from '../../../api/labels'
import type { AdmissionsMonthGradeRow } from '../../../api/types'
import { MODE_FILE_LABELS, MODE_LABELS, monthGradeTable, type Cell, type MonthGradeMode } from '../../../admissions/monthGrade'
import { rateCsvCell, ratio, formatRate } from '../../../admissions/statsFormat'
import { notifyError } from '../../../composables/notify'
import { buildCsv, downloadCsv, rocMonthCsv, type CsvCell } from '../../../utils/csv'

// 參觀、預繳、註冊統計表（2026-12-23，取代原本只有參觀的「月份 × 班別分布」）：開會要的那一張，
// 每個月一列、每個年級三欄，最下面是合計。兩種算法用切換的，寫清楚在數什麼（monthGrade.ts）。
// 看得到兩校以上時多一顆「各校一起匯出」：同一個條件逐校讀，合成一個檔、每一列帶校區；每一校都列同樣的月份與班別
// （沒有的寫 0），最後是各校合計，貼進開會的試算表不用再自己對齊、自己加。
const props = defineProps<{
  rows: readonly AdmissionsMonthGradeRow[]
  /** 預繳過、註冊了，但不知道是哪一天的筆數（舊資料沒有紀錄或事後補登）。 */
  withoutDate: number
  enrolledWithoutDate: number
  schoolYear: number | null
  semester: number | null
  campusKeys: readonly string[]
  csvName: (title: string) => string
  allCampusesName: (title: string) => string
}>()

const mode = ref<MonthGradeMode>('happened')
const table = computed(() => monthGradeTable(props.rows, mode.value))
const cohort = computed(() => mode.value === 'cohort')
const FIELDS = [['visit', '參觀'], ['deposit', '預繳'], ['enrolled', '註冊']] as const
const rateOf = (cell: Cell) => ratio(cell.deposit, cell.visit)

const title = computed(() => `參觀預繳註冊統計表-${MODE_FILE_LABELS[mode.value]}`)
const unknown = computed(() => [props.withoutDate ? `${props.withoutDate} 筆預繳` : '', props.enrolledWithoutDate ? `${props.enrolledWithoutDate} 筆註冊` : ''].filter(Boolean).join('、'))
const headers = (groups: readonly string[], rate: boolean) => [
  '月份', ...groups.flatMap((group) => [...FIELDS.map(([, label]) => `${group}${label}`), ...(rate && group === '合計' ? ['合計預繳率'] : [])]),
]
const line = (first: CsvCell, cells: Record<string, Cell>, groups: readonly string[], rate: boolean): CsvCell[] => [
  first,
  ...groups.flatMap((group) => {
    const cell = cells[group] ?? { visit: 0, deposit: 0, enrolled: 0 }
    return [cell.visit, cell.deposit, cell.enrolled, ...(rate && group === '合計' ? [rateCsvCell(rateOf(cell))] : [])]
  }),
]
function save(name: string, head: string[], lines: CsvCell[][]) {
  try {
    downloadCsv(name, buildCsv(head, lines))
  } catch {
    notifyError('匯出失敗，請再試一次。')
  }
}
function exportCsv() {
  const { groups, rows, total } = table.value
  const rate = cohort.value
  save(props.csvName(title.value), headers(groups, rate), [
    ...rows.map((row) => line(rocMonthCsv(row.month), row.cells, groups, rate)), line('合計', total, groups, rate),
  ])
}

const exporting = ref(false)
async function exportAll() {
  exporting.value = true
  // 檔名、怎麼算、有哪幾校都照按下去那一刻：還在讀時換了學年，檔名才不會寫成另一個學年。
  const name = props.allCampusesName(title.value)
  const campuses = [...props.campusKeys]
  const picked = mode.value
  const rate = cohort.value
  try {
    // 逐校讀：和換校區看到的是同一支 API、同一個條件，數字才會一樣。
    const results = await Promise.all(campuses.map((campus_key) =>
      getStats({ campus_key, school_year: props.schoolYear, semester: props.semester, reference_month: null })))
    const everyone = monthGradeTable(results.flatMap((result) => result.month_grade_rows), picked)
    // 每一校都照各校合起來的月份與班別列（某一校才有的「未滿 2 歲」也是），欄列才對得齊。
    const { groups } = everyone
    const months = everyone.rows.map((row) => row.month)
    const block = (campus: string, { rows, total }: Pick<typeof everyone, 'rows' | 'total'>) => [
      ...rows.map((row) => [campus, ...line(rocMonthCsv(row.month), row.cells, groups, rate)]),
      [campus, ...line('合計', total, groups, rate)],
    ]
    save(name, ['校區', ...headers(groups, rate)], [
      ...results.flatMap((result, index) => block(campusLabel(campuses[index]!), monthGradeTable(result.month_grade_rows, picked, months))),
      ...block('各校合計', everyone),
    ])
  } catch {
    notifyError('有學校的資料讀不到，沒有匯出。請再試一次。')
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <section class="mg" aria-labelledby="month-grade-title">
    <div class="mg__head">
      <h3 id="month-grade-title">參觀、預繳、註冊統計表</h3>
      <div class="mg__tools">
        <el-radio-group v-model="mode" size="small" aria-label="怎麼算">
          <el-radio-button v-for="(label, key) in MODE_LABELS" :key="key" :value="key">{{ label }}</el-radio-button>
        </el-radio-group>
        <template v-if="rows.length">
          <el-button size="small" text data-test="stats-csv" aria-label="把「參觀、預繳、註冊統計表」匯出 CSV" @click="exportCsv">匯出 CSV</el-button>
          <el-button v-if="campusKeys.length > 1" size="small" text :loading="exporting" data-test="month-grade-all" @click="exportAll">各校一起匯出</el-button>
        </template>
      </div>
    </div>
    <p class="hint mg__help" data-test="month-grade-help">
      <template v-if="cohort">每一列是那個月參觀的孩子，預繳、註冊是他們現在的狀態，退出的不算。剛參觀的還沒到會決定的時候，之後還會增加。</template>
      <template v-else>參觀看參觀日、預繳看標記預繳那天、註冊看註冊日，之後退出的也算收過。同一列的預繳不一定是那個月參觀的孩子，不能拿來算比率。<template v-if="unknown">另有 {{ unknown }}不知道是哪一天（舊資料或事後補登），只算在「{{ MODE_LABELS.cohort }}」。</template></template>
    </p>
    <p v-if="!table.rows.length" class="mg__empty">此區間尚無班別資料</p>
    <div v-else class="mg__scroll" role="region" tabindex="0" aria-label="參觀、預繳、註冊統計表（可左右捲動）">
      <table class="mg__table" data-test="month-grade">
        <thead>
          <tr>
            <th scope="col" rowspan="2" class="mg__month">月份</th>
            <th v-for="group in table.groups" :key="group" scope="colgroup" :colspan="cohort && group === '合計' ? 4 : 3" class="mg__group">{{ group }}</th>
          </tr>
          <tr>
            <template v-for="group in table.groups" :key="group">
              <th v-for="([field, label], index) in FIELDS" :key="field" scope="col" class="num" :class="{ 'mg__first': index === 0 }">{{ label }}</th>
              <th v-if="cohort && group === '合計'" scope="col" class="num">預繳率</th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in table.rows" :key="row.month">
            <th scope="row" class="mg__month num">{{ row.month }}</th>
            <template v-for="group in table.groups" :key="group">
              <td v-for="([field], index) in FIELDS" :key="field" class="num" :class="{ 'mg__first': index === 0, 'is-zero': !row.cells[group]![field] }">{{ row.cells[group]![field] }}</td>
              <td v-if="cohort && group === '合計'" class="num mg__rate">{{ formatRate(rateOf(row.cells[group]!)) }}</td>
            </template>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="mg__month">合計</th>
            <template v-for="group in table.groups" :key="group">
              <td v-for="([field], index) in FIELDS" :key="field" class="num" :class="{ 'mg__first': index === 0 }">{{ table.total[group]![field] }}</td>
              <td v-if="cohort && group === '合計'" class="num mg__rate">{{ formatRate(rateOf(table.total[group]!)) }}</td>
            </template>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
</template>

<style scoped>
.mg {
  min-width: 0;
}

.mg__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 4px;
}

.mg__head h3 {
  font-size: var(--text-md);
}

.mg__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.mg__help {
  margin-bottom: 8px;
}

.mg__empty {
  padding: 20px 16px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius);
  color: var(--ink-3);
  text-align: center;
}

.mg__scroll {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.mg__table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.mg__table th,
.mg__table td {
  padding: 6px 10px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: right;
  white-space: nowrap;
}

.mg__table thead th {
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.mg__table .mg__group {
  padding-bottom: 0;
  border-bottom: 0;
  border-left: 1px solid var(--line);
  text-align: center;
}

/* 年級和年級之間一條細線，三個數字才看得出是同一組。 */
.mg__table .mg__first {
  border-left: 1px solid var(--line);
}

.mg__table .mg__month {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--surface);
  text-align: left;
  vertical-align: bottom;
}

.mg__table thead .mg__month {
  background: var(--surface-2);
}

/* 0 淡一點：大半格子是 0，有數字的才跳得出來。 */
.is-zero {
  color: var(--ink-3);
}

.mg__rate {
  color: var(--ink-2);
}

.mg__table tfoot > tr > * {
  border-bottom: 0;
  font-weight: 600;
}

@media (max-width: 720px) {
  .mg__tools {
    width: 100%;
  }

  .mg__tools .el-radio-group {
    display: flex;
    flex: 1 1 100%;
  }

  .mg__tools :deep(.el-radio-button) {
    flex: 1;
  }

  .mg__tools :deep(.el-radio-button__inner) {
    width: 100%;
  }

  .mg__tools .el-button {
    margin: 0;
  }
}
</style>
