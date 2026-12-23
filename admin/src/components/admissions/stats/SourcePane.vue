<script setup lang="ts">
import { computed } from 'vue'
import type { AdmissionsStats } from '../../../api/types'
import { sourceCategoryLabel } from '../../../admissions/sourceCategories'
import type { StatsColumn } from '../../../admissions/statsFormat'
import AnalyticsExplainer from '../../analytics/AnalyticsExplainer.vue'
import StatsDimensionTable from '../StatsDimensionTable.vue'

// 來源分析（2026-12-23 改兩張表）：原本依家長填的原文分組，複選的每一種組合、同一個管道的每一種寫法各佔一列，
// 排第一的常常是「未填寫」，看不出哪個管道多。現在：
// - 家長怎麼知道我們：複選拆開、每個管道各算一次；自由文字依關鍵字歸到官網表單的六個選項（後端 channels.py），
//   合併了哪些寫法收在表格下面，歸錯了看得出來。
// - 來源分類：老師在訪視表單上選的（在校生弟妹、家長介紹…），原本填了卻沒有任何地方看得到。
const props = defineProps<{ stats: AdmissionsStats; csvName: (title: string) => string }>()

const UNFILLED = '未填寫'
const columns = (label: string): StatsColumn[] => [
  { key: 'name', label, sticky: true },
  { key: 'visit', label: '參觀人數', kind: 'bar' },
  { key: 'deposit', label: '預繳人數', kind: 'count' },
  { key: 'visit_to_deposit_rate', label: '預繳率', kind: 'rate' },
  { key: 'visit_to_deposit_range', label: '可能範圍', kind: 'range', rangeOf: 'visit_to_deposit_rate' },
]
const CHANNEL_COLUMNS = columns('管道')
const CATEGORY_COLUMNS = columns('來源分類')

const channels = computed(() => props.stats.by_channel.map((row) => ({ ...row, name: row.channel })))
const categories = computed(() => props.stats.by_source_category.map((row) => ({ ...row, name: row.code ? sourceCategoryLabel(row.code) : UNFILLED })))
/** 只有一種寫法、而且就是管道自己的名字，不用說明合併了什麼。 */
const merged = computed(() => props.stats.by_channel.filter((row) => row.variants.some((item) => item.text !== row.channel)))
const average = computed(() => props.stats.kpi.visit_to_deposit_rate)
</script>

<template>
  <div class="sources">
    <StatsDimensionTable
      title="家長怎麼知道我們"
      :export-filename="csvName('家長怎麼知道我們')"
      :rows="channels"
      :columns="CHANNEL_COLUMNS"
      row-key="channel"
      empty-text="此區間尚無來源資料"
      caption="家長可以複選，每個管道各算一次，相加會大於參觀人數。"
      sortable
      compact
      sample-key="visit"
      :average="average"
      :pin-last="UNFILLED"
    />
    <AnalyticsExplainer v-if="merged.length" summary="每個管道合併了哪些寫法" class="sources__merged" data-test="channel-variants">
      <p>官網預約表單的選項直接對應；老師手動填的依關鍵字歸類，認不出來的放在「其他」。資料本身沒有改，歸錯的到訪視明細把來源改成正確的說法就會移過去。</p>
      <dl>
        <div v-for="row in merged" :key="row.channel">
          <dt>{{ row.channel }}</dt>
          <dd><template v-for="(item, index) in row.variants" :key="item.text"><template v-if="index">、</template>{{ item.text }}<span class="num">（{{ item.count }}）</span></template><template v-if="row.variant_total > row.variants.length">，還有 {{ row.variant_total - row.variants.length }} 種寫法</template></dd>
        </div>
      </dl>
    </AnalyticsExplainer>
    <StatsDimensionTable
      title="來源分類"
      :export-filename="csvName('來源分類')"
      :rows="categories"
      :columns="CATEGORY_COLUMNS"
      row-key="name"
      empty-text="此區間尚無來源分類"
      caption="老師在招生訪視上選的，一筆只有一種。"
      sortable
      compact
      sample-key="visit"
      :average="average"
      :pin-last="UNFILLED"
    />
  </div>
</template>

<style scoped>
.sources {
  display: grid;
  gap: 24px;
  min-width: 0;
}

.sources__merged {
  margin-top: -16px;
}

.sources__merged dl {
  display: grid;
  gap: 6px;
  margin: 4px 0 0;
}

.sources__merged dl > div {
  display: grid;
  grid-template-columns: 11em minmax(0, 1fr);
  gap: 0 12px;
}

.sources__merged dt {
  font-weight: 600;
  color: var(--ink);
}

.sources__merged dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.sources__merged dd .num {
  color: var(--ink-3);
}

@media (max-width: 720px) {
  .sources__merged dl > div {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
