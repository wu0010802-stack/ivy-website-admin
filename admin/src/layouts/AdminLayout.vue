<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Opportunity, TopRight } from '@element-plus/icons-vue'
import { notifyError, notifyWarning } from '../composables/notify'
import { useNarrowScreen } from '../composables/useNarrowScreen'
import { useReturnScroll } from '../composables/useReturnScroll'
import { useAuthStore } from '../stores/auth'
import { useOpenRequestsStore } from '../stores/openRequests'
import { NAV_GROUPS, SEARCH_ONLY_GROUPS, canOpenPath } from '../router/nav'
import { websitePageUrl } from '../composables/websiteLinks'
import { tipSectionForPath } from '../tips/pageSections'
import AdminSidebar from '../components/AdminSidebar.vue'
import SessionLimitNotice from '../components/SessionLimitNotice.vue'

const auth = useAuthStore()
const openRequests = useOpenRequestsStore()
const router = useRouter()
const route = useRoute()
const isMobile = useNarrowScreen('(max-width: 900px)')
const drawerOpen = ref(false)
// 桌機側欄可以收成圖示欄，多出來的寬度給內容；收合記在瀏覽器裡，下次進來照舊。
// 私密視窗或封鎖 site data 時讀寫會丟例外，接住就好，收合只是便利。手機用抽屜，不收合。
const COLLAPSED_KEY = 'ivy-admin-sidebar-collapsed'
function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}
const sidebarCollapsed = ref(readCollapsed())
watch(sidebarCollapsed, value => {
  try {
    localStorage.setItem(COLLAPSED_KEY, value ? '1' : '0')
  } catch {
    /* 存不了不影響操作 */
  }
})
const main = ref<HTMLElement | null>(null)
const menuButton = ref<HTMLButtonElement | null>(null)
const pageTitle = computed(() => route.meta.title ?? '')
// 官網首頁。同網域部署的 base 是空字串，直接拿 base 當 href 會變成 href=""，新分頁開的是
// 目前這頁後台，所以一定要接上「/」。後台在獨立子網域時「/」會被轉回 /admin/，
// 要用登入回應帶來的官網 origin 組絕對網址（composables/websiteLinks.ts）。
const websiteHome = computed(() => websitePageUrl('/', auth.features.public_site_origin))
const websiteNote = '另開新分頁，顯示家長現在看到的版本；還沒發布的草稿不會出現'
// 使用小技巧（2026-11-20 從側欄最後一項搬到頁首）：在參觀案件、招生、官網內容這些頁面點，
// 直接打開那一類；其他頁面打開全部。在小技巧頁上點等於清掉分類與搜尋、回到全部。
const tipsLink = computed(() => {
  const section = tipSectionForPath(route.name === 'visit-detail' ? '/visit-requests' : route.path)
  return { path: '/tips', query: section ? { section } : {} }
})
// 側欄不掛數字；給自己的內容通知未讀時，
// 改在頁首出現一個連結，任何頁面都看得到、點了直接進去。
const unreadLinks = computed(() => {
  const user = auth.user
  const links: { to: string; label: string; short: string; count: number }[] = []
  if (openRequests.myNotices > 0 && canOpenPath('/releases', user)) {
    links.push({ to: '/releases', label: '內容通知未讀', short: '通知', count: openRequests.myNotices })
  }
  return links
})
// 內容分成首頁／各分頁／各校／全站共用四個子組（加素材庫、發布紀錄），麵包屑顯示共用的「官網內容」，
// 沒有區段的分組才用自己的名稱。我的帳號跟側欄搜尋一樣歸在「個人」；找不到頁面
// 這類不屬於任何分組的頁面不顯示這一行，不寫一個沒有資訊的「管理後台」。
const groupLabel = computed(() => {
  const group = [...NAV_GROUPS, ...SEARCH_ONLY_GROUPS].find(group => group.items.some(item =>
    item.path === route.path || (route.name === 'visit-detail' && item.name === 'visit-requests'),
  ))
  return group?.section ?? group?.label ?? ''
})
// 跨過 900px 斷點（轉橫、拉寬視窗）就收起手機抽屜。
watch(isMobile, () => { drawerOpen.value = false })
// 換頁順便更新頁首的待辦數字（store 內 30 秒內不重抓）。
watch(() => route.path, () => { openRequests.refresh() }, { immediate: true })
// 換頁從最上面看起；按上一頁回來的、重新整理的，回到剛才的位置。
const returnScroll = useReturnScroll()
// 先讀再等畫面：頁面自己整理網址（篩選寫進 query）時，記著的位置會被清掉。
const topAtLoad = returnScroll.savedTop()
onMounted(() => { if (topAtLoad) returnScroll.restore(topAtLoad) })
watch(() => route.path, async () => {
  drawerOpen.value = false
  const top = returnScroll.savedTop()
  returnScroll.cancel()
  await nextTick()
  if (top) returnScroll.restore(top)
  else main.value?.scrollIntoView({ block: 'start' })
  main.value?.focus({ preventScroll: true })
})
// 從通知信、同事貼的網址進了沒有權限的頁面，會被送回起始頁（router 帶 denied）。
// 說一聲是權限的關係，不要讓人以為連結壞了；說完把 denied 從網址拿掉，重新整理
// 不會再跳一次。起始頁自己也可能同時改網址（分校內容頁會帶上 ?campus=），那次
// replace 會蓋掉這裡的、把 denied 帶回來，所以跟著 fullPath 看：還在就再拿一次，
// 提示只說一次。
let announcedDenied: string | null = null
watch(() => route.fullPath, () => {
  const denied = route.query.denied
  if (denied == null) {
    announcedDenied = null
    return
  }
  const name = (Array.isArray(denied) ? denied[0] : denied) ?? ''
  if (announcedDenied !== name) {
    announcedDenied = name
    const title = router.getRoutes().find(record => record.name === name)?.meta.title
    notifyWarning(`你的帳號沒有${title ? `「${title}」` : '這個頁面'}的權限，已回到起始頁；需要的話請洽總管理者`)
  }
  const { denied: _, ...rest } = route.query
  void router.replace({ query: rest })
}, { immediate: true })
// 先換到登入頁，真正的登出在 router 的 beforeEach 裡（見 stores/auth.ts 的
// logoutPending）：頁面有未儲存的修改時，離頁攔截會先問，選留在這頁就不登出。
async function handleLogout() {
  // 連按兩下只算一次：前一次還在等離頁確認或伺服器回應。
  if (auth.logoutPending) return
  auth.logoutPending = true
  try {
    const failure = await router.push({ name: 'login' })
    if (failure) {
      // 選了留在這頁：仍是登入狀態，什麼都不做。
      if (auth.user) return
      // 網路慢、登出還沒回應時點了別的連結：換頁取消了，但登出已經完成。不能留在
      // 沒有登入者的頁面上（之後的 401 都不會導回登入頁），補一次換到登入頁。
      void router.replace({ name: 'login' })
    }
  } catch {
    notifyError('登出沒有完成（連線或伺服器錯誤），你仍是登入狀態，請再按一次登出')
    return
  } finally {
    auth.logoutPending = false
  }
  openRequests.reset()
}
</script>

<template>
  <div class="shell" :class="{ 'is-collapsed': sidebarCollapsed && !isMobile }">
    <a class="skip-link" href="#main">跳到主要內容</a>
    <aside v-if="!isMobile" class="side" aria-label="主選單"><AdminSidebar v-model:collapsed="sidebarCollapsed" @logout="handleLogout" /></aside>
    <!-- 關掉就拆掉：每次打開都從目前這一頁所在的位置看起，搜尋字也不留到下一次。 -->
    <el-drawer v-else v-model="drawerOpen" title="主選單" direction="ltr" :size="'min(320px, 88vw)'"
      :with-header="false" class="admin-nav-drawer" destroy-on-close @close-auto-focus="menuButton?.focus()">
      <AdminSidebar mobile @close="drawerOpen = false" @logout="handleLogout" />
    </el-drawer>
    <div class="main-col">
      <!-- is-crowded：有未讀通知鈕時手機頁首放不下，四個字的頁名會折成兩行（見下方 900px 的規則）。 -->
      <header class="top" :class="{ 'is-crowded': unreadLinks.length > 0 }">
        <button v-if="isMobile" ref="menuButton" class="top__menu" type="button" aria-label="開啟選單"
          :aria-expanded="drawerOpen" aria-haspopup="dialog" @click="drawerOpen = true">
          <!-- 三條線的漢堡圖示；Element Plus 的 Menu 是四格方塊，看起來像「應用程式」。 -->
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
        </button>
        <div class="top__heading"><span v-if="groupLabel" class="top__group">{{ groupLabel }}</span><h1>{{ pageTitle }}</h1></div>
        <nav v-if="unreadLinks.length" class="top__alerts" aria-label="未讀通知">
          <router-link v-for="link in unreadLinks" :key="link.to" :to="link.to" class="top__alert" :aria-label="`${link.label} ${link.count}`">
            <span class="top__alert-count num">{{ link.count > 99 ? '99+' : link.count }}</span><span class="top__alert-long">{{ link.label }}</span><span class="top__alert-short" aria-hidden="true">{{ link.short }}</span>
          </router-link>
        </nav>
        <!-- 手機只留燈泡圖示，字給報讀器（.top__tips-label 在 900px 以下視覺隱藏）。 -->
        <router-link class="top__tips" :to="tipsLink"><el-icon aria-hidden="true"><Opportunity /></el-icon><span class="top__tips-label">使用小技巧</span></router-link>
        <a class="top__site" :href="websiteHome" target="_blank" rel="noopener" aria-describedby="top-site-note"
          :title="websiteNote"><span><span class="top__site-verb">查看</span>官網</span> <el-icon><TopRight /></el-icon></a>
        <!-- title 在觸控裝置看不到，報讀器改讀這一句；兩處同一句，報讀器不會念出兩種說法。 -->
        <span id="top-site-note" class="visually-hidden">{{ websiteNote }}</span>
      </header>
      <main id="main" ref="main" class="main" tabindex="-1"><SessionLimitNotice /><router-view /></main>
    </div>
  </div>
</template>

<style scoped>
.shell { display: grid; grid-template-columns: var(--side-w) minmax(0, 1fr); min-height: 100svh; }
/* 收合不做寬度動畫：內容（表格、地圖、預覽）每一格都要重排，直接切換比較穩。 */
.shell.is-collapsed { grid-template-columns: var(--side-w-collapsed) minmax(0, 1fr); }
.skip-link { position: fixed; top: -100px; left: 16px; z-index: 3000; padding: 12px; border-radius: var(--radius); background: var(--ink); color: var(--surface); }
.skip-link:focus { top: 12px; }
/* overflow:hidden 是保險：側欄裡絕對定位的東西（例如數字的報讀文字）不能把整頁撐高。 */
/* view-transition-name：登入頁左邊的側欄與這裡同名，登入成功時原地展開（LoginView.vue 的 enterAdmin）。 */
.side { position: sticky; top: 0; height: 100svh; overflow: hidden; background: var(--sidebar-bg); view-transition-name: admin-side; }
.main-col { display: flex; flex-direction: column; min-width: 0; }
.top { position: sticky; top: 0; z-index: 10; display: flex; align-items: center; gap: 12px; min-height: var(--top-h); padding: 8px 28px; background: var(--surface); border-bottom: 1px solid var(--line); }
.top__heading { min-width: 0; display: grid; gap: 3px; margin-right: auto; }
.top__heading h1 { font-size: var(--text-xl); }
.top__group { font-size: var(--text-xs); color: var(--ink-3); }
.top__alerts { display: flex; flex-wrap: wrap; gap: 8px; }
.top__alert { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border: 1px solid var(--brand-gold); border-radius: var(--radius); background: var(--surface); font-size: var(--text-sm); color: var(--ink); }
.top__alert:hover { background: var(--surface-2); text-decoration: none; }
.top__alert-count { min-width: 20px; padding: 0 6px; border-radius: 999px; background: var(--brand-gold); color: var(--ink); font-size: var(--text-xs); font-weight: 600; line-height: 20px; text-align: center; }
.top__alert-short { display: none; }
.top__site, .top__tips { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--radius); font-size: var(--text-sm); color: var(--ink-2); }
.top__site:hover, .top__tips:hover { background: var(--surface-2); text-decoration: none; }
/* 圖示在字前面，跟「查看官網」字後面的 ↗ 一樣大；在小技巧頁上標成目前位置。 */
.top__tips .el-icon { font-size: var(--text-md); }
.top__tips.router-link-active { background: var(--surface-2); color: var(--ink); }
.top__menu { display: grid; place-items: center; flex-shrink: 0; width: 44px; height: 44px; padding: 0; border: 1px solid var(--line); background: var(--surface); color: var(--ink); border-radius: var(--radius); cursor: pointer; font-size: var(--text-2xl); }
.main { flex: 1; min-width: 0; padding: 28px 28px 48px; scroll-margin-top: var(--top-h); outline: none; }
/* 鍵盤往回移（Shift＋Tab）時，瀏覽器會把焦點捲進畫面；讓開固定的頁首，焦點才不會藏在它下面。 */
.main :deep(:focus-visible) { scroll-margin-top: calc(var(--top-h) + 12px); }
@media (max-width: 900px) {
  .shell { grid-template-columns: minmax(0, 1fr); }
  .top { padding: 0 16px; }
  .top__heading h1 { font-size: var(--text-xl); }
  .top__site { min-height: 44px; padding: 0 8px; }
  .top__tips { justify-content: center; min-width: 44px; min-height: 44px; padding: 0; }
  .top__tips .el-icon { font-size: var(--text-xl); }
  .top__tips-label { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .top__alert { min-height: 44px; padding: 0 8px; white-space: nowrap; }
  .top__alert-long { display: none; }
  .top__alert-short { display: inline; }
  .top__heading { flex: 1; margin-right: 0; }
  /* 手機同時有通知鈕時（2026-11-26）：間距收到 8px、「查看官網」只留「官網」兩個字（「查看」給報讀器），
     390 寬的頁名才有約 100px，「營運總覽」不再折成「營運總／覽」。沒有通知鈕時照舊。 */
  .top.is-crowded { gap: 8px; }
  .top.is-crowded .top__site-verb { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .top__alerts { margin-left: 0; flex-wrap: nowrap; }
  .main { padding: 20px 16px 32px; }
}
@media (max-width: 360px) { .top { gap: 8px; padding: 0 12px; } .top__heading h1 { font-size: var(--text-lg); } }
/* 列印（2026-12-23）：只留頁名與內容。「跳到主要內容」平常藏在畫面上方，印出來會壓在每一頁的內容上。 */
@media print {
  .shell { display: block; }
  .skip-link, .side, .top__menu, .top__alerts, .top__tips, .top__site { display: none; }
  .top { position: static; min-height: 0; padding: 0 0 8px; }
  .main { padding: 12px 0 0; }
}
</style>
