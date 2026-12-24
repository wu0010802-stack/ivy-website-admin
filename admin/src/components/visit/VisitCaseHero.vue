<script setup lang="ts">
import { computed } from 'vue'
import { Phone } from '@element-plus/icons-vue'
import { campusLabel, formatDateTime, formatShortDateTime, formatSlotWhen, manualSourceLabel, staffEmailById, staffLabelById } from '../../api/labels'
import { stageMeta } from '../../admissions/constants'
import { arrivedLabel } from '../../admissions/family'
import { injectVisitCase } from '../../composables/useVisitCase'
import { useNarrowScreen } from '../../composables/useNarrowScreen'
import { caseStageOf } from '../../composables/visitCaseStage'
import { relativeVisitTime } from '../../utils/visitSchedule'
import StatusTag from '../StatusTag.vue'
import VisitPrimaryAction from './VisitPrimaryAction.vue'

// 案件頁首（2026-10-06 方向 C）：家長・孩子、來源與最後處理、參觀時間與「結束了多久」、預定聯絡、
// 狀態；右邊（窄螢幕在下面）是撥號與這個階段的主動作。預覽面板用 compact：標題小一級、按鈕整排在下面。
const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const vc = injectVisitCase()

const showCall = computed(() => Boolean(vc.callPhone) && !vc.familyPending)
// 手機上還沒開始的案件（2026-11-27 後台 QA／TA）：這時沒有實心主鈕（「家長提早到了」是淡色的），
// 園長最常做的是打給家長，所以撥號改成整排的主鈕、排在最前面。桌機、預覽面板與其他階段照舊是文字連結。
const narrow = useNarrowScreen('(max-width: 900px)')
const callLeads = computed(() => narrow.value && !props.compact && caseStageOf(vc) === 'upcoming')

// 只對預約正常的案件寫相對時間；結束後暖黃（還沒標記到場）。
const relative = computed(() => {
  const d = vc.detail
  if (!d?.slot || d.status !== 'confirmed') return null
  const result = relativeVisitTime(d.slot, vc.clockNow)
  return result.text ? result : null
})
const source = computed(() => manualSourceLabel(vc.detail?.source) || '官網送出')
// 聯絡紀錄由新到舊排（後端），第一筆就是上次。
const lastNote = computed(() => vc.notes[0])
</script>

<template>
  <header v-if="vc.detail" class="detail__head case-hero" :class="{ 'case-hero--compact': compact }">
    <div class="case-hero__main">
      <h2 class="detail__title">{{ vc.detail.parent_name }}<span v-if="vc.detail.child_name" class="case-hero__child">・{{ vc.detail.child_name }}</span></h2>
      <p class="hint case-hero__sub">
        {{ campusLabel(vc.detail.campus_key) }}・{{ formatDateTime(vc.detail.created_at) }} {{ source }}<template v-if="vc.detail.created_by">（<span :title="staffEmailById(vc.detail.created_by, vc.staff) || undefined">{{ staffLabelById(vc.detail.created_by, vc.staff) }}</span> 登錄）</template>
      </p>
      <p v-if="vc.handled" class="hint detail__handled">最後處理：{{ vc.handled.who }}・{{ formatDateTime(vc.handled.at) }}・{{ vc.handled.what }}</p>
      <p v-if="vc.detail.related_request_id" class="hint">
        重新預約自 <router-link :to="`/visit-requests/${vc.detail.related_request_id}`">先前的案件</router-link>
      </p>
      <p v-if="vc.detail.slot" class="detail__when">
        <!-- 上一行是送出時間，這一行是參觀時間：兩個日期都沒有前綴，報讀要能分辨。 -->
        <span class="visually-hidden">參觀時間：</span>
        <span class="num">{{ formatSlotWhen(vc.detail.slot) }}</span>
        <small v-if="relative" class="case-hero__relative" :data-tone="relative.tone">{{ relative.text }}</small>
        <!-- 家長來電最常要改時間（2026-12-22）：表單仍在下面的設定列，這裡只是捷徑，不用先往下捲。
             「取消預約」留在最底、和主動作分開（第四輪），這裡不放。 -->
        <el-button v-if="vc.canHandle && vc.detail.status === 'confirmed'" link type="primary" class="case-hero__move" :disabled="vc.busy" @click="vc.openReschedule()">改場次</el-button>
      </p>
      <p v-if="vc.detail.day_closed && vc.detail.status === 'confirmed'" class="detail__day-closed">這天休假，請聯絡家長改期或取消</p>
      <template v-if="vc.detail.follow_up_at && vc.followUpTracked">
        <p class="detail__follow" :class="{ 'is-due': vc.followUpDue }">
          {{ vc.followUpDue ? '已到預定聯絡時間' : '預定聯絡' }} {{ formatDateTime(vc.detail.follow_up_at) }}
        </p>
        <!-- 打給家長之前要知道上次談到哪裡（2026-12-22）：全文在下面的歷程，這裡只留一行。 -->
        <p v-if="lastNote" class="hint detail__last-contact">上次聯絡 {{ formatShortDateTime(lastNote.created_at) }}：{{ lastNote.note }}</p>
      </template>
    </div>
    <div class="case-hero__side">
      <div v-if="vc.familyPending" class="detail__status-pending" aria-hidden="true" />
      <div v-else-if="vc.familyVisit" class="detail__status">
        <StatusTag :meta="stageMeta(vc.familyVisit)" size="large" />
        <span class="detail__status-sub num">{{ arrivedLabel(vc.familyVisit.visit_date) }}</span>
      </div>
      <div v-else-if="vc.statusDisplay" class="detail__status">
        <StatusTag :meta="vc.statusDisplay" size="large" />
        <span v-if="vc.statusDisplay.sub" class="detail__status-sub" :data-tone="vc.statusDisplay.tone">{{ vc.statusDisplay.sub }}</span>
      </div>
      <el-button
        v-if="showCall && callLeads"
        tag="a"
        :href="`tel:${vc.callPhone}`"
        type="primary"
        :icon="Phone"
        class="detail__call"
        :aria-label="`撥號給家長 ${vc.callPhone}`"
      >撥號給家長</el-button>
      <VisitPrimaryAction :plain="compact" />
      <el-button
        v-if="showCall && !callLeads"
        tag="a"
        :href="`tel:${vc.callPhone}`"
        link
        type="primary"
        :icon="Phone"
        class="detail__call"
        :aria-label="`撥號給家長 ${vc.callPhone}`"
      >撥號</el-button>
    </div>
  </header>
</template>

<style scoped>
.case-hero {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px 24px;
  margin-bottom: 24px;
}

.case-hero__main {
  flex: 1 1 320px;
  min-width: 0;
}

/* 家長稱呼、孩子姓名、登錄者與最後處理的人都是使用者輸入的字：很長又沒有空格時（390px 寬會把頁面
   撐出橫向捲軸）讓它在任何位置斷行，整串字照樣讀得到，不用省略號吃掉姓名。 */
.detail__title {
  min-width: 0;
  font-size: var(--text-4xl);
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.case-hero__sub {
  min-width: 0;
  margin-top: 4px;
  overflow-wrap: anywhere;
}

.detail__handled {
  min-width: 0;
  overflow-wrap: anywhere;
}

.detail__when {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  margin-top: 10px;
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--ink);
}

.case-hero__relative {
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--ink-2);
}

.case-hero__relative[data-tone='ended'] {
  color: var(--brand-gold-ink);
}

.case-hero__relative[data-tone='live'] {
  color: var(--status-live-ink);
}

.case-hero__move {
  margin-left: 4px;
}

.detail__follow {
  margin-top: 4px;
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.detail__follow.is-due,
.detail__day-closed {
  color: var(--brand-gold-ink);
  font-weight: 600;
}

.detail__day-closed {
  margin-top: 4px;
  font-size: var(--text-sm);
}

/* 紀錄長短不一：只留一行，不把右邊（手機在下面）的主按鈕往下推。 */
.detail__last-contact {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-hero__side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  margin-left: auto;
}

.detail__status {
  display: grid;
  justify-items: end;
  gap: 4px;
}

.detail__status-sub {
  font-size: var(--text-sm);
  color: var(--ink-2);
}

.detail__status-sub[data-tone='warning'] {
  color: var(--el-color-warning-dark-2);
  font-weight: 600;
}

.detail__call {
  min-height: 32px;
}

.case-hero--compact {
  margin-bottom: 0;
  padding: 16px 20px;
}

.case-hero--compact .detail__title {
  font-size: var(--text-xl);
}

.case-hero--compact .detail__when {
  font-size: var(--text-base);
}

.case-hero--compact .case-hero__side {
  width: 100%;
  margin-left: 0;
  align-items: stretch;
}

/* 預覽面板的高度很省：狀態與它的說明併成一行。「改場次」折到下一行時和上面的時間對齊（連結按鈕自帶左右內距）。 */
.case-hero--compact .detail__status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
}

.case-hero--compact .case-hero__move {
  margin-left: -3px;
}

@media (max-width: 900px) {
  .detail__title {
    font-size: var(--text-3xl);
  }

  .case-hero__side {
    width: 100%;
    margin-left: 0;
    align-items: stretch;
  }

  .detail__status {
    justify-items: start;
  }

  .detail__call,
  .case-hero__move {
    min-height: 44px;
  }

  .case-hero__move {
    margin-left: -3px;
  }
}
</style>
