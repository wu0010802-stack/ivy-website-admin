<script setup lang="ts">
import { computed, ref } from 'vue'
import { campusLabel } from '../../api/labels'
import { useNarrowScreen } from '../../composables/useNarrowScreen'
import CampusSelect from '../CampusSelect.vue'
import { schoolYearOptions } from '../../admissions/academic'
import { SEMESTER_LABELS } from '../../admissions/constants'
import type { Semester } from '../../admissions/useAdmissionsFilters'

// 招生入學與招生統計的頁首篩選：校區、入學學年、入學學期（2026-10-16 從 AdmissionsView 抽出，兩頁共用）。
const props = defineProps<{
  campus: string
  schoolYear: number | null
  semester: Semester | null
  campusKeys: readonly string[]
  defaultYear: number
  // 編班與缺額只看學年：學期選單拿掉（2026-11-15）。
  hideSemester?: boolean
  // 招生統計（2026-11-20）：用不到的條件整個不出現（不是停用）。五校比較、廣告成效不分校區；
  // 參觀預約、預約全程、招生潛力不分入學學年學期。值保留，切回用得到的分頁還在。
  hideCampus?: boolean
  hideTerm?: boolean
  // 和分頁同一列（招生統計黏住的導覽列、招生入學的寬畫面）：欄名不佔一行（下拉本身有 aria-label），
  // 整列只有一個控制項的高度。學年自己寫「入學 115 學年」，沒有欄名也不會看成參觀的年份。
  compact?: boolean
}>()
const emit = defineEmits<{
  'update:campus': [value: string]
  'update:schoolYear': [value: number | null]
  'update:semester': [value: Semester | null]
}>()

const multiCampus = computed(() => props.campusKeys.length > 1)
const showCampus = computed(() => !props.hideCampus)
const showTerm = computed(() => !props.hideTerm)
// 只有一校、又不分學年學期：沒有任何條件可選，整列不出現。
const hasFields = computed(() => (showCampus.value && multiCampus.value) || showTerm.value)
// 學年選項取新增／編輯表單（+3…−1）與原本頁首（+1…−2）的聯集：入學學年填到後年、大後年的訪視也選得到。
const yearOptions = computed(() => schoolYearOptions(props.defaultYear, [3, 2, 1, 0, -1, -2]))
// 「不限」是選單裡的第一個選項（2026-12-23）：原本要按那顆 14px 的 ✕ 才清得掉，沒有字說清掉之後看到什麼。
const ANY = 'all'
const ALL_YEARS = '所有入學學年'
const allTerms = computed(() => (props.schoolYear === null ? '不分學期' : '整學年'))
function pickYear(value: unknown) {
  emit('update:schoolYear', typeof value === 'number' ? value : null)
}
function pickSemester(value: unknown) {
  emit('update:semester', value === 1 || value === 2 ? value : null)
}

// 手機：三個篩選收成一顆摘要鈕，點開才出現（390px 疊起來會占掉半個首屏）。
const narrow = useNarrowScreen()
const filtersOpen = ref(false)
// 只有校區一個條件時（招生進度、預約成效…）直接放選單，不用先按「更改條件」再選一次（2026-12-23）。
const single = computed(() => !showTerm.value)
const filterSummary = computed(() => {
  const parts: string[] = []
  if (multiCampus.value && showCampus.value) parts.push(campusLabel(props.campus))
  if (!showTerm.value) return parts.join('・')
  parts.push(props.schoolYear === null ? ALL_YEARS : `入學 ${props.schoolYear} 學年`)
  if (!props.hideSemester && (props.semester || props.schoolYear !== null)) parts.push(props.semester ? SEMESTER_LABELS[props.semester] : allTerms.value)
  return parts.join('・')
})
</script>

<template>
  <button
    v-if="narrow && hasFields && !single"
    type="button"
    class="admissions__summary"
    :aria-expanded="filtersOpen"
    aria-controls="admissions-filters"
    @click="filtersOpen = !filtersOpen"
  >
    <span class="admissions__summary-text">{{ filterSummary }}</span>
    <span class="admissions__summary-action">{{ filtersOpen ? '收起' : '更改條件' }}</span>
  </button>
  <div
    v-if="hasFields && (!narrow || filtersOpen || single)"
    id="admissions-filters"
    class="toolbar admissions__filters"
    :class="{ 'admissions__filters--compact': compact, 'admissions__filters--single': narrow && single }"
  >
    <div v-if="showCampus" class="filter-field">
      <span v-if="multiCampus" :class="{ 'visually-hidden': compact }">校區</span>
      <CampusSelect :model-value="campus" :keys="campusKeys" @update:model-value="emit('update:campus', $event)" />
    </div>
    <div v-if="showTerm" class="filter-field">
      <span :class="{ 'visually-hidden': compact }">入學學年</span>
      <el-select
        :model-value="schoolYear ?? ANY"
        aria-label="入學學年"
        class="admissions__year"
        @update:model-value="pickYear"
      >
        <el-option :value="ANY" :label="ALL_YEARS" />
        <el-option v-for="year in yearOptions" :key="year" :label="compact ? `入學 ${year} 學年` : `${year} 學年`" :value="year" />
      </el-select>
    </div>
    <div v-if="showTerm && !hideSemester" class="filter-field">
      <span :class="{ 'visually-hidden': compact }">入學學期</span>
      <el-select
        :model-value="semester ?? ANY"
        aria-label="入學學期"
        @update:model-value="pickSemester"
      >
        <el-option :value="ANY" :label="allTerms" />
        <el-option :value="1" :label="SEMESTER_LABELS[1]" />
        <el-option :value="2" :label="SEMESTER_LABELS[2]" />
      </el-select>
    </div>
  </div>
</template>

<style scoped>
.admissions__filters .el-select {
  width: 140px;
}

.admissions__filters--compact {
  margin-bottom: 0;
}

.admissions__filters--compact .filter-field {
  gap: 0;
}

.admissions__filters--compact .el-select {
  width: 124px;
}

.admissions__filters--compact .admissions__year {
  width: 148px;
}

/* 手機只有校區一個條件：選單佔滿這一格，44px 高。 */
.admissions__filters--single .filter-field,
.admissions__filters--single .el-select {
  width: 100%;
}

.admissions__filters--single :deep(.el-select__wrapper) {
  min-height: 44px;
}

.admissions__summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  margin-bottom: 8px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  font-size: var(--text-base);
  text-align: left;
  cursor: pointer;
}

.admissions__summary-text {
  min-width: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.admissions__summary-action {
  flex: none;
  color: var(--el-color-primary);
  font-size: var(--text-sm);
}
</style>
