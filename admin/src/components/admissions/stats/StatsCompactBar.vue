<script setup lang="ts">
import { computed } from 'vue'
import { campusLabel } from '../../../api/labels'
import { currentTerm, schoolYearOptions, termLabel } from '../../../admissions/academic'
import { SEMESTER_LABELS } from '../../../admissions/constants'
import { STATS_SUB_LABELS } from '../../../admissions/statsNav'
import { isStatsSub, type StatsSub } from '../../../admissions/useAdmissionsFilters'
import CompactSelectBar, { type CompactSelect } from '../../CompactSelectBar.vue'

// 招生統計在 900px 以下捲過導覽列之後黏住的那一條（2026-12-23，同成效統計）：一頁在手機上最長 6,600px，
// 原本要換分頁、換校區都得一路捲回最上面。用不到的條件不出現（同頁首：招生進度沒有學年、廣告成效沒有校區）。
const props = defineProps<{
  sub: StatsSub
  groups: readonly { label: string; subs: readonly StatsSub[] }[]
  imports: boolean
  /** 空字串＝這一頁不分校區。 */
  campusKey: string
  campusKeys: readonly string[]
  /** undefined＝這一頁不分入學學年；null＝所有入學學年。 */
  schoolYear?: number | null
  /** 頁首選了哪一個學期：這裡不能改，但要寫出來，才不會以為看的是整學年。 */
  semester?: number | null
}>()
const emit = defineEmits<{ 'update:sub': [value: StatsSub]; 'update:campusKey': [value: string]; 'update:schoolYear': [value: number | null] }>()

const ALL = 'all'
const allYears = computed(() => (props.semester ? `所有學年的${SEMESTER_LABELS[props.semester === 2 ? 2 : 1]}` : '所有學年'))
const items = computed<CompactSelect[]>(() => [
  {
    key: 'sub', label: '要看哪一頁統計', value: props.sub, place: 'grow', test: 'stats-compact-sub',
    groups: [
      ...props.groups.map((group) => ({ label: group.label, options: group.subs.map((key) => ({ value: key, label: STATS_SUB_LABELS[key] })) })),
      ...(props.imports ? [{ label: '工具', options: [{ value: 'imports', label: STATS_SUB_LABELS.imports }] }] : []),
    ],
  },
  ...(props.schoolYear === undefined ? [] : [{
    key: 'year', label: '入學學年', value: props.schoolYear === null ? ALL : String(props.schoolYear), test: 'stats-compact-year',
    options: [
      { value: ALL, label: allYears.value },
      ...schoolYearOptions(currentTerm().schoolYear, [3, 2, 1, 0, -1, -2]).map((year) => ({ value: String(year), label: termLabel(year, props.semester ?? null) })),
    ],
  }]),
  ...(props.campusKey && props.campusKeys.length > 1 ? [{
    key: 'campus', label: '校區', value: props.campusKey, test: 'stats-compact-campus',
    options: props.campusKeys.map((key) => ({ value: key, label: campusLabel(key) })),
  }] : []),
])

function change(key: string, value: string) {
  if (key === 'sub' && isStatsSub(value)) emit('update:sub', value)
  if (key === 'campus') emit('update:campusKey', value)
  if (key === 'year') emit('update:schoolYear', value === ALL ? null : Number(value))
}
</script>

<template>
  <CompactSelectBar label="換分頁、學年或校區" :items="items" data-test="stats-compact" @change="change" />
</template>
