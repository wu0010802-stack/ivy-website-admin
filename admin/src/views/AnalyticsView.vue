<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AnalyticsCompactBar from '../components/analytics/AnalyticsCompactBar.vue'
import AnalyticsToc from '../components/analytics/AnalyticsToc.vue'
import BookingAttributionPanel from '../components/analytics/BookingAttributionPanel.vue'
import BusinessProfilePanel from '../components/analytics/BusinessProfilePanel.vue'
import ContactHoursPanel from '../components/analytics/ContactHoursPanel.vue'
import CrawlerPanel from '../components/analytics/CrawlerPanel.vue'
import MonthlyPanel from '../components/analytics/MonthlyPanel.vue'
import NotFoundPanel from '../components/analytics/NotFoundPanel.vue'
import OverviewPanel from '../components/analytics/OverviewPanel.vue'
import SiteSummary from '../components/analytics/SiteSummary.vue'
import SpeedPanel from '../components/analytics/SpeedPanel.vue'
import StatsHealthBanner from '../components/analytics/StatsHealthBanner.vue'
import { searchPeriod } from '../api/googleInsights'
import ContentInterestPanel from '../components/ContentInterestPanel.vue'
import CruxPanel from '../components/CruxPanel.vue'
import LineInsightsPanel from '../components/LineInsightsPanel.vue'
import SearchInsightsPanel from '../components/SearchInsightsPanel.vue'
import { useNarrowScreen } from '../composables/useNarrowScreen'
import { usePermissions } from '../composables/usePermissions'
import { useReturnScroll } from '../composables/useReturnScroll'
import { useSectionArrival } from '../composables/useSectionArrival'
import {
  ANALYTICS_DAY_OPTIONS, ANALYTICS_DEVICE_OPTIONS, ANALYTICS_SECTIONS, ANALYTICS_TABS, DEFAULT_ANALYTICS_DAYS, DEFAULT_ANALYTICS_DEVICE, DEFAULT_ANALYTICS_TAB,
  isInterestView, type AnalyticsDays, type AnalyticsDevice, type AnalyticsSection, type AnalyticsTab, type InterestView,
} from '../components/analytics/filters'
import { provideAnalyticsRequests } from '../components/analytics/requests'

// 成效統計：官網有沒有人看、從哪裡來、有沒有走到預約，全站合計、不分校區。
// 2026-11-12：18 張表分成幾類（各回答一個問題）、整頁共用一組期間與裝置；三個選擇都寫在網址（router.replace，
// 不堆歷史），重新整理、傳給同事打開是同一個畫面。分類沿用案件列表與小技巧頁的 status-tabs（放不下就換行）。
// 2026-12-23：第一類是「總覽」，數字和建議都連到說明它的那張表（網址多一個 #表）；從那裡過去是往前一頁
// （router.push），看完按上一頁就回到總覽剛才的位置。同一份資料整頁只讀一次（analytics/requests.ts）。
// 「各校預約」「預約孩子的班別」2026-10-13 搬到招生統計 → 參觀預約；舊連結的 ?tab=booking 回到第一類。
const route = useRoute()
const router = useRouter()
const requests = provideAnalyticsRequests()

function queryChoice<T extends string | number>(name: string, allowed: readonly T[], fallback: T) {
  return computed<T>({
    get: () => {
      const raw = route.query[name]
      return allowed.find((value) => String(value) === raw) ?? fallback
    },
    set: (value) => {
      const query = { ...route.query }
      if (value === fallback) delete query[name]
      else query[name] = String(value)
      void router.replace({ query }).catch(() => {})
    },
  })
}

const tab = queryChoice<AnalyticsTab>('tab', ANALYTICS_TABS.map((item) => item.key), DEFAULT_ANALYTICS_TAB)
const days = queryChoice<AnalyticsDays>('days', ANALYTICS_DAY_OPTIONS.map((item) => item.value), DEFAULT_ANALYTICS_DAYS)
// 「走到預約」頁尾的網站來源讀預約案件，期間跟整頁同一段：早於成效統計起算日就從起算日開始，
// 同一類裡不會一張表寫 11/13 起、另一張寫 10/24 起（2026-11-20）。
const bookingRange = computed(() => {
  const { start, end } = searchPeriod(days.value)
  return { from: start, to: end }
})
const bookingPeriod = computed(() => `${bookingRange.value.from.replaceAll('-', '/')}–${bookingRange.value.to.replaceAll('-', '/')}`)
const device = queryChoice<AnalyticsDevice>('device', ANALYTICS_DEVICE_OPTIONS.map((item) => item.value), DEFAULT_ANALYTICS_DEVICE)

// 「看了什麼」「怎麼來、怎麼逛」「走到預約」共用同一個內容興趣面板（同一份資料），換分類只是切換顯示；
// 在看別的分類時，內容興趣停在上一次看的那一類，不跟著重排。
// 各分類第一次打開才掛上、之後用 v-show 切：打開總覽時不必把另外三十幾張表也畫出來。
const onInterest = computed(() => isInterestView(tab.value))
const interestView = ref<InterestView>(isInterestView(tab.value) ? tab.value : 'content')
const opened = reactive(new Set<AnalyticsTab>([tab.value]))
const openedInterest = computed(() => [...opened].some(isInterestView))
watch(tab, (value) => {
  opened.add(value)
  if (isInterestView(value)) interestView.value = value
}, { flush: 'sync' })
/** 期間在這一類有沒有用：每月比較一列就是一個月。 */
const usesDays = computed(() => tab.value !== 'monthly')

// 只提示正在看的那一類：另一類在背景重讀不用寫出來。
// 2026-11-12 起兩個外部數據各掛在一類底下：Chrome 真實使用者（CrUX）在「網站狀況」、Google 搜尋（Search Console）
// 在「怎麼來、怎麼逛」，切到那一類才向後端要（後端另有快取）。Google 搜尋跟著整頁的期間；CrUX 是 28 天滾動，
// 不隨期間變，所以不會有「更新中」。
// 這幾支外部數據的 API 要 admissions.stats_site（全站數字，只有總管理者有，backend/app/insights/routes.py）；
// 其他角色一律 403，面板會永遠停在「請重新載入」，所以沒有權限就不放（2026-11-12 QA M3）。
const { can } = usePermissions()
const showExternal = computed(() => can('admissions.stats_site'))
const updating = reactive({ overview: false, interest: false, search: false, site: false })
const statusText = computed(() => {
  const busy =
    tab.value === 'overview' ? updating.overview
    : tab.value === 'site' ? updating.site
    : tab.value === 'journey' ? updating.interest || updating.search
    : updating.interest
  return busy && usesDays.value ? '更新中…' : ''
})

// ---- 切回來太久沒更新就重讀（2026-12-23）----
// 這一頁常常開著不關，隔天切回來「近 28 天」「今天」都還停在昨天。離開超過十分鐘再回來就整批重讀，
// 舊數字先留著；不做定時輪詢。Google、LINE 的資料後端自己快取好幾個小時，不跟著重讀。
const STALE_MS = 10 * 60_000
let readAt = Date.now()
function refreshIfStale() {
  if (document.visibilityState !== 'visible' || Date.now() - readAt < STALE_MS) return
  readAt = Date.now()
  requests.refresh()
}
watch(days, () => { readAt = Date.now() })
onMounted(() => document.addEventListener('visibilitychange', refreshIfStale))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', refreshIfStale))

// ---- 2026-11-26 第五輪：類內目次、換分類回到那一類的開頭 ----
// 黏住的那一塊底下那條線離視窗頂端多遠：目次捲到某一張表、換分類回到開頭，都讓內容停在這條線下面。
// 桌機是頁首＋條件列，條件列的高度會變（視窗窄時條件換到第二行），所以每次現量；
// 900px 以下條件列不黏，捲過之後換成 48px 的一條（AnalyticsCompactBar，2026-12-23）。
const page = ref<HTMLElement | null>(null)
const bar = ref<HTMLElement | null>(null)
const toc = ref<InstanceType<typeof AnalyticsToc> | null>(null)
const contentStart = ref<HTMLElement | null>(null)
const DEFAULT_TOP_H = 64
const COMPACT_H = 48
const START_GAP = 20
const narrow = useNarrowScreen('(max-width: 900px)')
const topHeight = () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-h')) || DEFAULT_TOP_H
function stickyLine(): number {
  if (narrow.value) return topHeight() + COMPACT_H
  const el = bar.value
  if (!el) return DEFAULT_TOP_H
  return getComputedStyle(el).position === 'sticky' ? topHeight() + el.offsetHeight : topHeight()
}

const { arrive, cancel: cancelArrival } = useSectionArrival(stickyLine)
const returnScroll = useReturnScroll()
/** 網址指定的那張表（從總覽點過來、同事貼的網址）；這一類沒有這張就不理。 */
const wanted = computed(() => {
  const target = route.hash.slice(1)
  return ANALYTICS_SECTIONS[tab.value].some((item) => item.target === target) ? target : null
})
function goToWanted() {
  if (!wanted.value) return
  toc.value?.mark(wanted.value)
  arrive(wanted.value)
}
onMounted(() => { if (wanted.value && !returnScroll.savedTop()) void nextTick(goToWanted) })

// 換分類時人常在頁面中段（條件列黏著）：新的那一類要從它開頭那一句答案看起，不是停在同樣的捲動位置
// （原本從「怎麼來、怎麼逛」3,000px 處換到「走到預約」，會落在最後面的「帶著記住的校區回來」）。
// 還在頁面最上面時不動。按上一頁、下一頁回來的，回到剛才看的位置；網址指定了某張表的，過去那一張。
watch([tab, wanted], async ([value], [before]) => {
  const savedTop = returnScroll.savedTop()
  cancelArrival()
  returnScroll.cancel()
  await nextTick()
  if (savedTop) {
    returnScroll.restore(savedTop)
    return
  }
  if (wanted.value) {
    goToWanted()
    return
  }
  const start = contentStart.value
  if (value === before || !start || window.scrollY <= 0) return
  // 開頭那一句和條件列之間留和平常一樣的間距（條件列的 margin-bottom）。
  const top = start.getBoundingClientRect().top - START_GAP
  const line = stickyLine()
  if (top < line) window.scrollTo({ top: Math.max(0, window.scrollY + top - line) })
})

// 用 Tab 走到被黏住那一列蓋住的位置時，瀏覽器捲動要多留它的高度：高度寫成樣式變數，條件換行或目次出現時跟著變。
let barObserver: ResizeObserver | null = null
// 分類與期間那幾排捲出畫面（900px 以下）才出現那一條；還看得到時同樣的東西不放兩份。
// 看的是那幾排、不是整塊條件列：換分類後停在開頭時，最下面的目次還露在頁首底下，剛剛用的那一條不能因此不見。
const row = ref<HTMLElement | null>(null)
const passed = ref(false)
let barWatcher: IntersectionObserver | null = null
onMounted(() => {
  if (!bar.value) return
  if (typeof ResizeObserver !== 'undefined') {
    barObserver = new ResizeObserver(() => page.value?.style.setProperty('--analytics-bar-h', `${bar.value?.offsetHeight ?? 0}px`))
    barObserver.observe(bar.value)
  }
  if (typeof IntersectionObserver !== 'undefined') {
    barWatcher = new IntersectionObserver(([entry]) => {
      if (entry) passed.value = !entry.isIntersecting && entry.boundingClientRect.top < 0
      // 多扣 8px：換分類後那幾排的下緣剛好貼在頁首底線上，貼著也會被算成「看得到」。
    }, { rootMargin: `-${topHeight() + 8}px 0px 0px` })
    if (row.value) barWatcher.observe(row.value)
  }
})
onBeforeUnmount(() => {
  barObserver?.disconnect()
  barWatcher?.disconnect()
})
const compact = computed(() => narrow.value && passed.value)
const tocState = ref<{ sections: AnalyticsSection[]; active: string | null }>({ sections: [], active: null })
</script>

<template>
  <div ref="page" class="page analytics">
    <StatsHealthBanner />
    <div ref="bar" class="analytics__bar">
      <div class="analytics__inner">
        <div ref="row" class="analytics__row">
          <div class="status-tabs analytics__tabs" role="group" aria-label="要看哪一類統計">
            <button
              v-for="item in ANALYTICS_TABS"
              :key="item.key"
              type="button"
              class="status-tab"
              :class="{ 'is-active': tab === item.key }"
              :aria-pressed="tab === item.key"
              @click="tab = item.key"
            >{{ item.label }}</button>
          </div>
          <div v-if="usesDays" class="analytics__filters">
            <span class="hint analytics__status" role="status">{{ statusText }}</span>
            <el-select v-if="onInterest" v-model="device" class="analytics__device" aria-label="要看哪一種裝置的造訪" data-test="analytics-device">
              <el-option v-for="option in ANALYTICS_DEVICE_OPTIONS" :key="option.value" :value="option.value" :label="option.label" />
            </el-select>
            <el-radio-group v-model="days" class="analytics__days" aria-label="統計的期間">
              <el-radio-button v-for="option in ANALYTICS_DAY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</el-radio-button>
            </el-radio-group>
          </div>
        </div>
        <!-- 這一類有哪幾張表（2026-11-26）：點了捲到那一張，捲動時標出現在看到哪一張。總覽一個畫面看得完，沒有目次。 -->
        <AnalyticsToc v-show="ANALYTICS_SECTIONS[tab].length" ref="toc" class="analytics__toc" :sections="ANALYTICS_SECTIONS[tab]" :line="stickyLine" @wait="arrive" @change="tocState = $event" />
      </div>
    </div>
    <div class="analytics__compact">
      <Transition name="analytics-compact">
        <AnalyticsCompactBar
          v-if="compact"
          :tab="tab"
          :days="days"
          :show-days="usesDays"
          :sections="tocState.sections"
          :section="tocState.active"
          @tab="tab = $event"
          @days="days = $event"
          @jump="toc?.jump($event)"
        />
      </Transition>
    </div>
    <div ref="contentStart" class="analytics__start" aria-hidden="true" />

    <OverviewPanel v-if="opened.has('overview')" v-show="tab === 'overview'" :days="days" @updating="updating.overview = $event" />

    <ContentInterestPanel v-if="openedInterest" v-show="onInterest" :days="days" :device="device" :view="interestView" @updating="updating.interest = $event" />
    <SearchInsightsPanel v-if="showExternal && opened.has('journey')" v-show="tab === 'journey'" :days="days" :active="tab === 'journey'" @updating="updating.search = $event" />
    <!-- Google 商家檔案（2026-11-25）：按月、背景每天同步，不隨期間；同樣要 admissions.stats_site，接在 Google 搜尋後面。 -->
    <BusinessProfilePanel v-if="showExternal && opened.has('journey')" v-show="tab === 'journey'" :active="tab === 'journey'" />
    <!-- LINE 好友與官網 LINE 按鈕（2026-11-16）：同樣要 admissions.stats_site，掛在「怎麼來、怎麼逛」。 -->
    <LineInsightsPanel v-if="showExternal && opened.has('journey')" v-show="tab === 'journey'" :days="days" :active="tab === 'journey'" />
    <BookingAttributionPanel v-if="showExternal && tab === 'convert'" :campus-key="null" :range="bookingRange" :period-label="bookingPeriod" :device-filtered="device !== 'all'" />
    <ContactHoursPanel v-if="opened.has('convert')" v-show="tab === 'convert'" :days="days" :active="tab === 'convert'" :device-filtered="device !== 'all'" />

    <MonthlyPanel v-if="opened.has('monthly')" v-show="tab === 'monthly'" :active="tab === 'monthly'" />

    <!-- 網站狀況（2026-12-23）：給協助維護官網的人看的。兩種來源的速度並排，再來是找不到的網址、搜尋引擎與 AI。 -->
    <template v-if="opened.has('site')">
      <SiteSummary v-show="tab === 'site'" :days="days" :active="tab === 'site'" />
      <div v-show="tab === 'site'" class="analytics__pair">
        <SpeedPanel :days="days" :active="tab === 'site'" @updating="updating.site = $event" />
        <CruxPanel v-if="showExternal" :active="tab === 'site'" />
      </div>
      <NotFoundPanel v-show="tab === 'site'" :days="days" :active="tab === 'site'" />
      <CrawlerPanel v-show="tab === 'site'" :days="days" :active="tab === 'site'" />
    </template>
  </div>
</template>

<style scoped>
/* 說明與表格裡的長句：最後一行不只剩一個字（會繼承，整頁都算；不支援的瀏覽器照平常斷行）。 */
.analytics {
  text-wrap-style: pretty;
}

/* 條件列：第一行分類在左、條件在右，第二行是這一類的目次（放不下一行時怎麼排，見下面的 @container 與 720px 以下）。
   整塊黏在頁首下面（2026-11-20）：一類有 1,400～8,000px，捲到中段也換得了分類與期間、看得到現在是哪一段。
   做法同招生統計的導覽列：底色用 box-shadow 往右鋪滿、clip-path 裁成一條（不用負邊距，不會多出橫向捲軸、不蓋到側欄）。 */
.analytics__bar {
  position: sticky;
  top: var(--top-h);
  z-index: 5;
  margin-bottom: 20px;
  /* 貼近頁首：說明那一行 2026-12-23 拿掉（分類的名稱已經講了同一件事），第一眼早一點看到數字。 */
  margin-top: -14px;
  padding-top: 10px;
  border-bottom: 1px solid var(--line);
  background: var(--surface-2);
  box-shadow: 0 0 0 100vmax var(--surface-2);
  clip-path: inset(0 -100vmax 0 -28px);
  /* 條件列自己的寬度決定裡面怎麼排（見下面的 @container）：側欄收合與否內容區寬度差 196px，不能只看視窗寬度。 */
  container: analytics-bar / inline-size;
}

.analytics__inner {
  display: grid;
  gap: 4px;
}

.analytics__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;
  min-width: 0;
}

.analytics__row:last-child,
.analytics__row:has(+ .analytics__toc[style*='none']) {
  padding-bottom: 10px;
}

/* 目次那一排的底線疊在條件列的底線上（同招生統計的分頁列）。 */
.analytics__toc {
  margin-bottom: -1px;
}

/* 換分類時用來量「這一類從哪裡開始」的記號，不佔高度。 */
.analytics__start {
  height: 0;
}

.analytics__tabs {
  margin-bottom: 0;
}

.analytics__filters {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}

.analytics__device {
  width: 132px;
}

.analytics__days {
  flex-wrap: nowrap;
}

/* 期間、單位這些切換鈕選好就很少再動，不用實心藍搶過數字：和分類同一種選取樣子（淡底、深一階的字）。 */
.analytics :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
  box-shadow: -1px 0 0 0 var(--el-color-primary-light-5);
  color: var(--admin-accent-hover);
  font-weight: 600;
}

.analytics :deep(.el-radio-button:first-child .el-radio-button__original-radio:checked + .el-radio-button__inner) {
  box-shadow: none;
}

/* 比畫面寬、可以左右捲的表（都標了 role="region"）：還有東西的那一邊有一道淡淡的陰影，捲到底就不見。
   原本只是整欄被切掉，看不出右邊還有。純樣式：會動的兩塊底色蓋住不會動的陰影。 */
.analytics :deep([role='region'][tabindex='0']) {
  background:
    linear-gradient(to right, var(--surface) 40%, transparent) left / 32px 100%,
    linear-gradient(to left, var(--surface) 40%, transparent) right / 32px 100%,
    linear-gradient(to right, color-mix(in oklab, var(--ink) 16%, transparent), transparent) left / 10px 100%,
    linear-gradient(to left, color-mix(in oklab, var(--ink) 16%, transparent), transparent) right / 10px 100%;
  background-attachment: local, local, scroll, scroll;
  background-repeat: no-repeat;
}

/* 900px 以下捲過條件列之後黏住的那一條：外層不佔高度，出現時不會推動頁面；左右補到畫面邊。 */
.analytics__compact {
  position: sticky;
  top: var(--top-h);
  z-index: 6;
  height: 0;
  margin-inline: -16px;
}

.analytics-compact-enter-active,
.analytics-compact-leave-active {
  transition: opacity 160ms var(--ease-out), transform 160ms var(--ease-out);
}

.analytics-compact-enter-from,
.analytics-compact-leave-to {
  opacity: 0;
  transform: translateY(-12px);
}

/* 兩種來源的網頁速度並排，好對照；放不下就上下排。 */
.analytics__pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.analytics__pair > :only-child {
  grid-column: 1 / -1;
}

.analytics__pair :deep(.crux) {
  margin-top: 0;
}

@media (max-width: 1100px) {
  .analytics__pair {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* 標題後面的補充（「入學試算」「造訪次數與占當月」）放不下時整段換到下一行、靠左對齊，不拆成「活動代／碼」。 */
.analytics :deep(.panel__head h2) {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 10px;
}

.analytics :deep(.panel__head h2 > span) {
  margin-left: 0;
}

/* 面板標題列一律同一個高度：有「匯出 CSV」的原本比沒有的高 18px，兩欄並排時標題對不齊。
   按鈕能按的範圍不變，只是不撐高標題列。 */
.analytics :deep(.panel__head > .el-button),
.analytics :deep(.panel__head .interest__head-actions > .el-button) {
  margin-block: -9px;
}

/* 從總覽或網址直接過來的那張表：外框亮一下再淡掉，看得出是哪一張。 */
.analytics :deep(.panel.is-arrived) {
  animation: analytics-arrived 1.8s var(--ease-out);
}

@keyframes analytics-arrived {
  0%, 35% { box-shadow: 0 0 0 3px color-mix(in oklab, var(--admin-accent) 55%, transparent); }
  100% { box-shadow: 0 0 0 3px transparent; }
}

/* 減少動態：不漸漸淡掉，亮著一會兒就收。 */
@media (prefers-reduced-motion: reduce) {
  .analytics :deep(.panel.is-arrived) {
    animation: none;
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--admin-accent) 55%, transparent);
  }
}

/* 用 Tab 走到被黏住那一列蓋住的位置時，瀏覽器捲動要多留它的高度，焦點才不會藏在下面。
   桌機的高度由頁面量好寫在 --analytics-bar-h（條件換行、目次出現時會變）；900px 以下是那一條的 48px。 */
@media (min-width: 901px) {
  .analytics :deep(:focus-visible) {
    scroll-margin-top: calc(var(--top-h) + var(--analytics-bar-h, 96px) + 12px);
  }
}

@media (max-width: 900px) {
  .analytics :deep(:focus-visible) {
    scroll-margin-top: calc(var(--top-h) + 60px);
  }
}

/* 桌機但內容區放不下「分類＋條件」一行（視窗約 1,280px 以下而且側欄展開）：條件不自己佔一行，
   改和目次同一行（目次在左、可左右捲，條件在右），黏住的高度維持兩行約 100px，不變成三行 144px。
   總覽沒有目次，條件自己靠右一行。 */
@media (min-width: 901px) {
  @container analytics-bar (max-width: 979px) {
    .analytics__inner {
      grid-template-columns: minmax(0, 1fr) auto;
      column-gap: 16px;
    }

    .analytics__row {
      display: contents;
    }

    .analytics__tabs {
      grid-column: 1 / -1;
      justify-self: start;
    }

    .analytics__toc {
      grid-row: 2;
      grid-column: 1;
      align-self: end;
    }

    .analytics__filters {
      grid-row: 2;
      grid-column: 2;
      margin-left: 0;
      padding-bottom: 6px;
    }
  }
}

/* 900px 以下不黏：分類、條件、目次加起來約 200px，會吃掉手機四分之一的畫面；捲過之後換成 48px 的一條。 */
@media (max-width: 900px) {
  .analytics__bar {
    position: static;
    margin-top: 0;
    padding-top: 0;
    box-shadow: none;
    clip-path: none;
  }
}

/* 網站來源接在內容興趣面板後面：前一個兄弟不是 .panel，共用樣式的 .panel + .panel 間距吃不到，這裡補上。 */
.analytics > .attribution {
  margin-top: 20px;
}

@media (max-width: 720px) {
  .analytics__row {
    gap: 8px;
  }

  /* 六類排成兩列三欄，每一顆 44px 高。 */
  .analytics__tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 100%;
  }

  .analytics__tabs .status-tab {
    justify-content: center;
    min-height: 44px;
    padding: 0 4px;
  }

  /* 裝置與期間排同一列（原本各佔一列）：選單 1、期間 2 的比例，期間三顆平分。 */
  .analytics__filters {
    flex-wrap: wrap;
    gap: 8px;
    width: 100%;
    margin-left: 0;
  }

  .analytics__status {
    flex-basis: 100%;
  }

  .analytics__status:empty {
    display: none;
  }

  .analytics__device {
    flex: 1 1 100px;
    width: auto;
    min-width: 0;
  }

  .analytics__days {
    flex: 2 1 190px;
    min-width: 0;
  }

  .analytics__days :deep(.el-radio-button) {
    flex: 1;
    min-width: 0;
  }

  .analytics__days :deep(.el-radio-button__inner) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 44px;
    padding-inline: 4px;
  }

  .analytics__device :deep(.el-select__wrapper) {
    min-height: 44px;
    padding-inline: 10px;
  }

  .analytics :deep(.panel__head > .el-button),
  .analytics :deep(.panel__head .interest__head-actions > .el-button) {
    margin-block: -11px;
  }

  /* 面板最後一行是「這些數字怎麼算」時，它自己就有 44px 高，下面不用再留白。 */
  .analytics :deep(.panel__body:has(> .explainer:last-child)) {
    padding-bottom: 4px;
  }
}

/* 很窄的手機（360px 以下）：「怎麼來、怎麼逛」七個字要放進三分之一寬，字小一階。 */
@media (max-width: 380px) {
  .analytics__tabs .status-tab {
    padding: 0 2px;
    font-size: var(--text-sm);
  }
}
</style>
