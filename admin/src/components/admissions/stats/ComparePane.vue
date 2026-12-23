<script setup lang="ts">
import { computed, ref } from 'vue'
import { getAreaCompare, getCompare, getProgressCampuses } from '../../../api/admissions'
import { campusLabel } from '../../../api/labels'
import type { AdmissionsRate } from '../../../api/types'
import { taipeiToday, termLabel } from '../../../admissions/academic'
import { AREA_COMPARE_NOTE } from '../../../admissions/areaCompareFormat'
import { SEMESTER_LABELS } from '../../../admissions/constants'
import { formatRate } from '../../../admissions/statsFormat'
import { useStatsData } from '../../../admissions/useStatsData'
import { csvFilename } from '../../../utils/csv'
import LoadFailure from '../../analytics/LoadFailure.vue'
import AreaCompareTable from '../AreaCompareTable.vue'
import CompareTable from '../CompareTable.vue'
import CampusProgressTable from '../progress/CampusProgressTable.vue'

// 五校比較（規格 9.3，官網延伸）：看得到兩校以上才有。四張表各讀各的、各自成敗（2026-12-23 起不等單校的招生統計）。
// 由上到下：哪一校要幫忙（下一個 8 月離目標還差幾位）→ 同樣給 60 天，誰的家長比較快預繳 → 件數與比率 → 周邊環境。
const props = defineProps<{ campusKeys: readonly string[]; schoolYear: number | null; semester: number | null; active: boolean }>()
const emit = defineEmits<{ 'open-area': [campusKey: string] }>()

const scope = () => props.campusKeys.join(',')
const progress = useStatsData({ scope, active: () => props.active, load: getProgressCampuses })
const compare = useStatsData({
  scope: () => `${scope()}|${props.schoolYear ?? ''}|${props.semester ?? ''}`, active: () => props.active, load: () => getCompare(props.schoolYear, props.semester),
})
defineExpose({ invalidate: () => progress.invalidate() })
// 五校周邊環境（2026-11-16 規格 §6.2）：不吃學年學期（人口、園所都是當下資料），範圍 1／3／6 公里是畫面狀態（預設 3、不進網址）。
const radius = ref<1 | 3 | 6>(3)
const area = useStatsData({ scope, detail: () => String(radius.value), active: () => props.active, load: () => getAreaCompare(radius.value) })
// el-radio-group 回報 string | number | boolean：只收 1、3、6。
function setRadius(value: string | number | boolean | undefined) {
  const km = Number(value)
  if (km === 1 || km === 3 || km === 6) radius.value = km
}

const result = computed(() => compare.data.value)
/** 實際用的學年學期（回應的，不是請求前推算的）。 */
const termText = computed(() => {
  if (!result.value) return ''
  if (result.value.school_year !== null) return termLabel(result.value.school_year, result.value.semester)
  return result.value.semester ? `所有學年的${SEMESTER_LABELS[result.value.semester === 2 ? 2 : 1]}` : '所有入學學年'
})
// 五校在這個範圍都沒有招生訪視時不畫整張 0 與「—（0/0）」，寫一句。
const empty = computed(() => (result.value?.rows ?? []).every((row) => row.visit === 0))

// 同樣給 60 天（2026-12-23）：各校開始記錄的時間不同，剛開始記的學校家長多半還沒走到註冊，直接比註冊率等於比誰的資料比較舊。
const MIN_SAMPLE = 20
const matured = computed(() => (result.value?.rows ?? []).map((row) => ({
  key: row.campus_key, name: campusLabel(row.campus_key), visits: row.matured.deposit_rate.denominator, days: row.matured.days,
  deposit: row.matured.deposit_rate, enrolled: row.matured.enrolled_rate,
})))
const days = computed(() => matured.value[0]?.days ?? 60)
const enough = (rate: AdmissionsRate) => rate.denominator >= MIN_SAMPLE
</script>

<template>
  <div class="compare">
    <section class="compare__block" aria-label="各校招生進度">
      <LoadFailure v-if="progress.failed.value" message="讀不到各校的招生進度。" :stale="progress.data.value ? '剛才' : ''" @retry="progress.reload()" />
      <CampusProgressTable v-if="progress.data.value" :data="progress.data.value" full title="各校招生進度" />
      <el-skeleton v-else-if="!progress.failed.value" :rows="7" animated class="compare__skeleton" />
      <p class="hint">「離目標」是下一個 8 月入學的那一屆，用各校「編班與缺額」的預估人數對目標；不隨頁首的入學學年改變。</p>
    </section>

    <LoadFailure v-if="compare.failed.value" message="讀不到五校比較。" :stale="result ? '剛才' : ''" @retry="compare.reload()" />
    <el-skeleton v-if="!result && !compare.failed.value" :rows="8" animated class="compare__skeleton" />
    <p v-else-if="result && empty" class="empty-note" data-test="compare-empty">
      {{ termText }}五校都還沒有招生訪視。新增訪視，或在參觀案件標記家長已到場後，這裡就會有各校的比較。
    </p>
    <template v-else-if="result">
      <section class="compare__block" aria-labelledby="matured-title" data-test="matured">
        <h3 id="matured-title">同樣給 {{ days }} 天，各校有多少家長預繳、註冊（{{ termText }}）</h3>
        <p class="hint">只看參觀滿 {{ days }} 天的家長（事後補登的不算），在那 {{ days }} 天裡就預繳、註冊的比率。各校開始記錄的時間不一樣，下面那張表的註冊率會偏袒資料比較舊的學校，要比快慢看這一張。</p>
        <div class="matured-wrap"><table class="matured">
          <thead><tr><th scope="col">校區</th><th scope="col" class="num">參觀滿 {{ days }} 天</th><th scope="col">{{ days }} 天內預繳</th><th scope="col">{{ days }} 天內註冊</th></tr></thead>
          <tbody>
            <tr v-for="row in matured" :key="row.key">
              <th scope="row">{{ row.name }}</th>
              <td class="num">{{ row.visits }} 位</td>
              <template v-if="enough(row.deposit)">
                <td v-for="(rate, name) in { deposit: row.deposit, enrolled: row.enrolled }" :key="name">
                  <span class="matured__track" aria-hidden="true"><span class="matured__bar" :style="{ width: `${rate.value ?? 0}%` }" /></span>
                  <span class="num matured__rate">{{ formatRate(rate.value) }}<small>{{ rate.numerator }}／{{ rate.denominator }}</small></span>
                </td>
              </template>
              <td v-else colspan="2" class="matured__few">還不到 {{ MIN_SAMPLE }} 位，先不比</td>
            </tr>
          </tbody>
        </table></div>
      </section>
      <CompareTable :rows="result.rows" :term="termText" :export-filename="csvFilename('招生統計', '五校比較', termText, taipeiToday())" />
    </template>

    <section class="compare__block area-compare" aria-label="周邊環境">
      <div class="compare__area-head">
        <span class="compare__area-label" aria-hidden="true">周邊環境範圍</span>
        <el-radio-group :model-value="radius" size="small" aria-label="範圍" @update:model-value="setRadius">
          <el-radio-button v-for="km in [1, 3, 6]" :key="km" :value="km">{{ km }} 公里</el-radio-button>
        </el-radio-group>
      </div>
      <LoadFailure v-if="area.failed.value" message="讀不到周邊環境。" :stale="area.data.value ? `${area.data.value.radius_km} 公里` : ''" @retry="area.reload()" />
      <template v-if="area.data.value">
        <AreaCompareTable
          :data="area.data.value"
          :export-filename="csvFilename('招生統計', '五校周邊環境', `${area.data.value.radius_km}公里`, taipeiToday())"
          @open-area="emit('open-area', $event)"
        />
        <p class="hint">{{ AREA_COMPARE_NOTE }}</p>
      </template>
      <el-skeleton v-else-if="!area.failed.value" :rows="6" animated class="compare__skeleton" />
    </section>
  </div>
</template>

<style scoped>
.compare {
  display: grid;
  gap: 28px;
  min-width: 0;
}

.compare__block {
  min-width: 0;
}

.compare__block h3 {
  margin-bottom: 4px;
  font-size: var(--text-md);
}

.compare__skeleton {
  min-height: 240px;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.compare__area-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 8px;
}

.compare__area-label {
  color: var(--ink-2);
}

.compare__block > .hint:last-child {
  margin-top: 6px;
}

.matured-wrap {
  max-width: 840px;
  margin-top: 8px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.matured {
  width: 100%;
  border-collapse: collapse;
}

.matured tbody tr:last-child > * {
  border-bottom: 0;
}

.matured th,
.matured td {
  padding: 8px 14px;
  border-bottom: 1px solid var(--line);
  font-weight: 400;
  text-align: left;
  white-space: nowrap;
}

.matured thead th {
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.matured .num {
  text-align: right;
}

.matured__track {
  display: inline-block;
  width: 120px;
  height: 8px;
  margin-right: 10px;
  border-radius: 4px;
  background: var(--surface-3);
  vertical-align: middle;
}

.matured__bar {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--el-color-primary);
}

.matured__rate small {
  margin-left: 6px;
  color: var(--ink-3);
}

.matured__few {
  color: var(--ink-3);
}

@media (max-width: 720px) {
  .matured th,
  .matured td {
    padding: 8px 10px;
  }

  .matured__track {
    display: block;
    width: 100%;
    height: 6px;
    margin: 0 0 4px;
  }

  .matured .matured__rate,
  .matured__rate small {
    display: block;
    margin-left: 0;
    text-align: left;
  }
}
</style>
