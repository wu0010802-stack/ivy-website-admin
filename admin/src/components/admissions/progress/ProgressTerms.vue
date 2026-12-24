<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue'
import { ArrowRight } from '@element-plus/icons-vue'
import type { AdmissionsProgress, ProgressTerm } from '../../../api/types'
import { taipeiToday } from '../../../admissions/academic'
import { gapText, recordsLink, rosterLink, rosterYear, termName } from '../../../admissions/progressText'
import { NO_VALUE } from '../../../admissions/statsFormat'

// 招生進度「各入學學期」（2026-12-23）：每個學期招到哪裡、離目標還差幾位，舊到新。主要在招的那一學期預設展開各年級；
// 已經結束的學期收在一顆按鈕後面。「還在考慮」連到名單，點過去就是那幾位（同一校、同一學期）。
const props = defineProps<{ data: AdmissionsProgress; canOpenRecords: boolean }>()

type Counts = Pick<ProgressTerm, 'visits' | 'open' | 'deposits' | 'enrolled'>
/** numbers：預估／目標。學期那一列寬的時候寫出是什麼，窄的畫面只留數字。 */
interface Gap { text: string; numbers: string; labelled?: string }
interface Row { key: string; name: string; counts: Counts; gap: Gap | null }

const id = useId()
const keyOf = (term: { school_year: number | null; semester: number | null }) => `${term.school_year ?? 'none'}-${term.semester ?? ''}`
const mainKey = computed(() => keyOf(props.data.main_term))
const older = computed(() => props.data.terms.filter((term) => term.ended && term.visits > 0))
const showOlder = ref(false)
const terms = computed(() => props.data.terms.filter((term) => (term.ended ? showOlder.value && term.visits > 0 : true)))
/** 有在用編班表的學校才有「離目標」這一欄。 */
const hasSeats = computed(() => props.data.terms.some((term) => term.seats))
/** 正在讀的這個學期不是在招的，沒有離目標還差幾位；已經結束的、編班表還算不到的寫「—」。 */
const noSeats = (term: ProgressTerm) => (!term.ended && term.starts_on && term.starts_on <= taipeiToday() ? '已開學' : NO_VALUE)

// 使用者自己開關過的照他的；沒碰過的只展開主要在招的學期。
const toggled = reactive(new Map<string, boolean>())
const isOpen = (term: ProgressTerm) => toggled.get(keyOf(term)) ?? keyOf(term) === mainKey.value
const toggle = (term: ProgressTerm) => toggled.set(keyOf(term), !isOpen(term))

/** 「8 月入學」「2 月入學」；已經開學的寫學期開始的日子。 */
function when(term: ProgressTerm): string {
  if (!term.starts_on) return ''
  const [year = '', month = ''] = term.starts_on.split('-')
  return `${year}/${month} 開學`
}

function gapOf(term: ProgressTerm): Gap | null {
  const seats = term.seats
  if (!seats) return null
  const text = gapText(seats.gap)
  if (!text) return { text: '目標沒設齊', numbers: `預估 ${seats.estimate}` }
  return { text, numbers: `${seats.estimate}／${seats.target}`, labelled: `預估 ${seats.estimate}／目標 ${seats.target}` }
}

function gradesOf(term: ProgressTerm): Row[] {
  const seats = new Map((term.seats?.grades ?? []).map((item) => [item.grade, item]))
  return term.grades.map((grade) => {
    const seat = grade.grade ? seats.get(grade.grade) : undefined
    const text = gapText(seat?.gap)
    return {
      key: grade.grade ?? 'none',
      name: grade.grade ?? '沒填班別',
      counts: grade,
      gap: text && seat ? { text, numbers: `${seat.estimate}／${seat.target}` } : null,
    }
  })
}

const openList = (term: ProgressTerm) => ({
  path: '/admissions-stats',
  query: { campus: props.data.campus_key, sub: 'nodeposit', nd: 'open', sy: String(term.school_year), sem: String(term.semester) },
})
const lastYear = computed(() => {
  const row = props.data.last_year
  if (!row) return ''
  return `上一屆（${termName(row)}）最後：參觀 ${row.visits}、預繳 ${row.deposits}、註冊 ${row.registered}（園方統計表，算到 ${row.as_of.replaceAll('-', '/')}；和上面後台記錄的來源不同）。`
})
</script>

<template>
  <section class="terms" :aria-labelledby="`${id}-title`">
    <h2 :id="`${id}-title`" class="terms__title">各入學學期招到哪裡</h2>
    <table class="terms__table" data-test="progress-terms">
      <thead>
        <tr>
          <th scope="col">入學學期</th>
          <th scope="col" class="num terms__visits">參觀</th>
          <th scope="col" class="num">還在<wbr>考慮</th>
          <th scope="col" class="num">預繳</th>
          <th scope="col" class="num">註冊</th>
          <th v-if="hasSeats" scope="col" class="num">離目標<small class="terms__unit">預估／目標</small></th>
        </tr>
      </thead>
      <template v-for="term in terms" :key="keyOf(term)">
        <tbody :class="{ 'is-main': keyOf(term) === mainKey, 'is-ended': term.ended }">
          <tr>
            <th scope="row">
              <button type="button" class="terms__toggle" :aria-expanded="isOpen(term)" :aria-controls="`${id}-${keyOf(term)}`" @click="toggle(term)">
                <el-icon class="terms__caret" :class="{ 'is-open': isOpen(term) }" aria-hidden="true"><ArrowRight /></el-icon>
                <span>
                  <span class="terms__name">{{ termName(term) }}</span>
                  <span v-if="when(term)" class="terms__when num">{{ when(term) }}</span>
                  <span class="terms__inline num">參觀 {{ term.visits }}</span>
                </span>
              </button>
            </th>
            <td class="num terms__visits">{{ term.visits }}</td>
            <td class="num">
              <router-link v-if="term.open && term.school_year !== null" class="terms__link" :to="openList(term)" :aria-label="`${termName(term)}還在考慮的 ${term.open} 位，看名單`">{{ term.open }}</router-link>
              <template v-else>{{ term.open }}</template>
            </td>
            <td class="num"><strong>{{ term.deposits }}</strong></td>
            <td class="num">{{ term.enrolled }}</td>
            <td v-if="hasSeats" class="num terms__gap">
              <template v-if="gapOf(term)"><strong>{{ gapOf(term)!.text }}</strong><small><span v-if="gapOf(term)!.labelled" class="terms__wide">{{ gapOf(term)!.labelled }}</span><span :class="{ 'terms__short': gapOf(term)!.labelled }">{{ gapOf(term)!.numbers }}</span></small></template>
              <router-link v-else-if="term.school_year === null && canOpenRecords" class="terms__link" :to="recordsLink(data.campus_key, { miss: 'term' })">去補</router-link>
              <span v-else-if="term.school_year !== null" class="terms__none">{{ noSeats(term) }}</span>
            </td>
          </tr>
        </tbody>
        <tbody v-show="isOpen(term)" :id="`${id}-${keyOf(term)}`" class="terms__grades">
          <tr v-for="grade in gradesOf(term)" :key="grade.key">
            <th scope="row"><span class="visually-hidden">{{ termName(term) }} </span>{{ grade.name }}<span class="terms__inline num">參觀 {{ grade.counts.visits }}</span></th>
            <td class="num terms__visits">{{ grade.counts.visits }}</td>
            <td class="num">{{ grade.counts.open }}</td>
            <td class="num">{{ grade.counts.deposits }}</td>
            <td class="num">{{ grade.counts.enrolled }}</td>
            <td v-if="hasSeats" class="num terms__gap"><template v-if="grade.gap">{{ grade.gap.text }}<small>{{ grade.gap.numbers }}</small></template></td>
          </tr>
        </tbody>
      </template>
    </table>
    <button v-if="older.length" type="button" class="terms__more" :aria-expanded="showOlder" @click="showOlder = !showOlder">
      {{ showOlder ? '收起已經結束的學期' : `看已經結束的 ${older.length} 個學期` }}
    </button>
    <p v-if="lastYear" class="hint terms__last" data-test="progress-last-year">{{ lastYear }}</p>
    <!-- 有「離目標」時說清楚它樂觀在哪裡；沒有時說怎麼樣才會有。 -->
    <p v-if="hasSeats" class="hint terms__last">離目標先當舊生都會續讀，只扣掉編班表上標了「下學年不讀」的。</p>
    <p v-else class="hint terms__last" data-test="progress-no-seats">
      這裡還沒有離目標還差幾位：要先在「編班與缺額」把在籍的孩子排進班級、設好目標。<router-link v-if="canOpenRecords" :to="rosterLink(data.campus_key, rosterYear(data))">去編班與缺額</router-link>
    </p>
  </section>
</template>

<style scoped>
.terms {
  min-width: 0;
  container: terms / inline-size;
}

.terms__title {
  margin-bottom: 4px;
  font-size: var(--text-md);
}

.terms__table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.terms__table th,
.terms__table td {
  padding: 9px 0 9px 14px;
  border-top: 1px solid var(--line);
  font-weight: 400;
  text-align: left;
  vertical-align: top;
}

.terms__table th:first-child {
  padding-left: 0;
}

.terms__table thead th {
  padding-block: 6px;
  border-top: 0;
  font-size: var(--text-sm);
  color: var(--ink-3);
  vertical-align: bottom;
}

.terms__table .num {
  text-align: right;
  white-space: nowrap;
}

.terms__table thead .num {
  white-space: normal;
  word-break: keep-all;
}

/* 主要在招的那一學期最大聲；已經結束的退後。 */
.is-main .terms__name,
.terms__table strong {
  font-weight: 600;
}

.is-ended th,
.is-ended td {
  color: var(--ink-3);
}

.is-ended strong {
  font-weight: 400;
}

/* 整個學期名稱都是開關：各年級收在下面，按哪裡都打得開。 */
.terms__toggle {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: -9px 0;
  padding: 9px 8px 9px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.terms__toggle:hover .terms__name {
  color: var(--admin-accent-strong);
}

.terms__toggle:focus-visible,
.terms__more:focus-visible {
  outline: 2px solid var(--admin-accent);
  outline-offset: -2px;
  border-radius: 4px;
}

.terms__caret {
  flex: none;
  margin-top: 4px;
  font-size: var(--text-xs);
  color: var(--ink-3);
  transition: transform 150ms var(--ease-out);
}

.terms__caret.is-open {
  transform: rotate(90deg);
}

.terms__name {
  white-space: nowrap;
}

.terms__short,
.terms__unit {
  display: none;
}

.terms__none {
  color: var(--ink-3);
}

.terms__when {
  margin-left: 8px;
  font-size: var(--text-sm);
  color: var(--ink-3);
}

.terms__inline {
  display: none;
}

.terms__gap small {
  display: block;
  font-size: var(--text-xs);
  color: var(--ink-3);
}

.terms__grades th,
.terms__grades td {
  padding-block: 5px;
  border-top: 0;
  color: var(--ink-2);
}

.terms__grades th:first-child {
  padding-left: 18px;
}

.terms__grades .terms__gap small {
  display: inline;
  margin-left: 6px;
}

.terms__grades tr:last-child > * {
  padding-bottom: 12px;
}

.terms__more {
  min-height: 36px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--admin-accent-strong);
  font: inherit;
  font-size: var(--text-sm);
  cursor: pointer;
}

.terms__more:hover {
  color: var(--admin-accent-hover);
}

.terms__last {
  margin-top: 4px;
}

/* 窄（手機、側欄展開的平板）：參觀數併到學期名稱下面，留給「離目標」。 */
@container terms (max-width: 460px) {
  .terms__visits {
    display: none;
  }

  .terms__when {
    display: none;
  }

  .terms__table .terms__inline {
    display: block;
    font-size: var(--text-sm);
    color: var(--ink-3);
    text-align: left;
  }

  .terms__wide {
    display: none;
  }

  .terms__short {
    display: inline;
  }

  .terms__unit {
    display: block;
    font-size: var(--text-xs);
    font-weight: 400;
  }

  .terms__table th,
  .terms__table td {
    padding-left: 8px;
  }

  .terms__grades .terms__gap small {
    display: block;
    margin-left: 0;
  }
}

@media (max-width: 720px) {
  .terms__toggle {
    min-height: 44px;
  }

  .terms__more {
    min-height: 44px;
    font-size: var(--text-base);
  }

  /* 數字本身只有十幾 px 寬：連結撐滿整格，手指按得到。 */
  .terms__link {
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    min-height: 44px;
    margin: -9px 0 -9px -8px;
    padding: 9px 0 9px 8px;
  }
}
</style>
