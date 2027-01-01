<script setup lang="ts">
import type { SiteContent } from '~/types/site-content'
import { getCampusSocials } from '~/utils/campus-socials'
import { isPlainLeftClick } from '~/utils/campusPhotoMorph'
import { httpsUrl, siteLink } from '~/utils/site-links'
import { cancelScrollFrame, requestScrollFrame, type ScrollFrameTask } from '~/utils/scrollFrame'
import { telHref } from '~/utils/tel-href'

// hero：這一頁有首頁全幅影片（.studio-hero，首頁與 /preview 預覽首頁時）。頁首的透明疊字版與膠囊規則掛在
// header 自己的 class 上（studio.css 的 `.is-hero-page`／`.is-pill-nav`），不再用 `body:has(.studio-hero)`：
// body 當 :has 錨點時，整頁任何節點插入或移除都會讓約八成元素重算樣式（2026-11-05 流暢度量測）。
const props = defineProps<{ content: SiteContent; hero?: boolean }>()

const route = useRoute()

// 首頁、入學資訊頁（2026-09-24 改首頁版型）、特色教學頁與關於常春藤頁（2026-09-26，同入學頁版型）、
// 30 週年頁（2026-10-04）這五個頁面，任何寬度捲過 COMPACT_AT 都收成浮動膠囊；
// 其他頁面（常春藤環境、最新消息、預約、隱私權政策等）桌機維持展開頁首與 `.navigation`，
// 只在 900px 以下（手機／平板）跟進，同一張膠囊選單卡（2026-09-23：手機內頁頁首原本一直佔 78px）。
// 常春藤環境頁 2026-09-28 改成淺色紙底首屏（手繪版），不再是深色照片 hero，所以不在名單內。
const PILL_PAGES = ['/', '/about', '/admission', '/curriculum', '/anniversary']
const isNarrow = ref(false)
// 桌機展開列放不下主選單（超過 5 項時）：選單收進同一張選單卡，預約鈕不被推出視窗。
const navCollapsed = ref(false)
const usePanel = computed(() => PILL_PAGES.includes(route.path) || isNarrow.value || navCollapsed.value)
// 預約頁本身不再放「預約參觀」鈕，任何寬度都不放（查詢／取消頁 /visit/manage 仍保留）。
const isBookingPage = computed(() => route.path === '/visit' || (route.path.startsWith('/visit/') && route.path !== '/visit/manage'))
const COMPACT_AT = 40

const isScrolled = ref(false)
const headerState = ref<'hero' | 'compact'>('hero')
const isMenuOpen = ref(false)
const isPanelVisible = ref(false)
const isPanelAnimating = ref(false)

const headerRef = ref<HTMLElement | null>(null)
const headerTopRef = ref<HTMLElement | null>(null)
const pillRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const menuToggleRef = ref<HTMLButtonElement | null>(null)
const pillToggleRef = ref<HTMLButtonElement | null>(null)

let panelOpener: HTMLElement | null = null
let panelHideTimer = 0
let panelFocusTimer = 0

const reduceMotion = computed(() =>
  import.meta.client ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false
)

function positionPanel() {
  const header = headerRef.value
  const panel = panelRef.value
  const anchor = headerState.value === 'compact' ? pillRef.value : headerTopRef.value
  if (!header || !panel || !anchor) return

  const compact = headerState.value === 'compact'
  const base = header.getBoundingClientRect()
  const rect = anchor.getBoundingClientRect()
  const width = !compact && navCollapsed.value ? 420 : Math.max(rect.width, compact ? 420 : 0)
  let left = rect.right - base.left - width
  if (width === rect.width) left = rect.left - base.left
  left = Math.min(Math.max(left, 16), Math.max(16, header.clientWidth - width - 16))

  panel.classList.toggle('from-bar', !compact)
  panel.style.top = `${rect.bottom - base.top + 8}px`
  panel.style.left = `${left}px`
  panel.style.width = `${width}px`
  panel.style.setProperty('--menu-available-height', `${Math.max(120, window.innerHeight - rect.bottom - 24)}px`)
}

// 膠囊鈕在桌機看得到「選單 Menu」，可及名稱要以看得到的字開頭，語音控制才對得上。
const toggleLabel = computed(() => (isMenuOpen.value ? '關閉導覽選單' : '開啟導覽選單'))

function openPanel(opener: HTMLElement | null) {
  clearTimeout(panelHideTimer)
  clearTimeout(panelFocusTimer)
  panelOpener = opener
  isPanelVisible.value = true
  isMenuOpen.value = true
  campusPinned = false
  nextTick(() => {
    positionPanel()
    requestAnimationFrame(() => requestAnimationFrame(() => (isPanelAnimating.value = true)))
    const first = panelRef.value?.querySelector<HTMLElement>('a')
    panelFocusTimer = window.setTimeout(
      () => first?.focus({ preventScroll: true }),
      reduceMotion.value ? 0 : 320
    )
  })
}

function closePanel(returnFocus = true) {
  if (!isPanelVisible.value) return
  const inside = panelRef.value?.contains(document.activeElement)
  isPanelAnimating.value = false
  isMenuOpen.value = false
  clearTimeout(panelHideTimer)
  clearTimeout(panelFocusTimer)
  panelHideTimer = window.setTimeout(
    () => (isPanelVisible.value = false),
    reduceMotion.value ? 0 : 320
  )
  if (returnFocus && inside && panelOpener) panelOpener.focus({ preventScroll: true })
}

function closeNav() {
  isMenuOpen.value = false
}

function closeMenu() {
  closeNav()
  closePanel(false)
}

function onToggleClick(button: 'menu' | 'pill') {
  if (!usePanel.value) {
    isMenuOpen.value = !isMenuOpen.value
    return
  }
  if (!isPanelVisible.value) openPanel(button === 'menu' ? menuToggleRef.value : pillToggleRef.value)
  else closePanel()
}

function onPanelClick(event: MouseEvent) {
  if ((event.target as HTMLElement).closest('a')) closePanel(false)
}

// 捲動時排進共用的捲動幀、拿這一幀開頭讀好的 scrollY（utils/scrollFrame.ts，2026-11-10）：
// 原本自己的 rAF 排在簾幕之後，光是讀 window.scrollY 就逼整頁同步重排（手機 4 倍降速 10–33ms）。
function updateHeaderState(scrollY = window.scrollY) {
  isScrolled.value = scrollY > COMPACT_AT
  if (!usePanel.value) return
  const next = scrollY > COMPACT_AT ? 'compact' : 'hero'
  if (headerState.value === next) return
  headerState.value = next
  if (next === 'hero') closePanel(false)
  else if (isPanelVisible.value) positionPanel()
}

const headerTask: ScrollFrameTask = { write: updateHeaderState }
function onScroll() {
  requestScrollFrame(headerTask)
}

function onResize() {
  measureNav()
  if (isPanelVisible.value) positionPanel()
}

// 5 項以內的寬度都驗過放得下，不量。收起來時選單是 display:none、量不到，先攤開再量，同一幀內改回去。
const NAV_ALWAYS_FITS = 5
function measureNav() {
  const header = headerRef.value
  const top = headerTopRef.value
  if (!header || !top) return
  let collapsed = false
  if (!isNarrow.value && primaryNav.value.length > NAV_ALWAYS_FITS) {
    header.classList.remove('is-nav-collapsed')
    collapsed = top.scrollWidth > top.clientWidth
    header.classList.toggle('is-nav-collapsed', collapsed)
  }
  if (navCollapsed.value === collapsed) return
  closeMenu()
  navCollapsed.value = collapsed
  headerState.value = 'hero'
  nextTick(updateHeaderState)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (isPanelVisible.value) {
    closePanel()
    return
  }
  if (isMenuOpen.value) {
    closeNav()
    menuToggleRef.value?.focus()
  }
}

function onPointerdown(event: PointerEvent) {
  if (isPanelVisible.value && !headerRef.value?.contains(event.target as Node)) closePanel(false)
}

// Tab／讀屏焦點離開頁首（選單卡、膠囊、按鈕）就關卡，免得在被蓋住的頁面上操作。
// relatedTarget 為 null（觸控點卡內空白處、視窗失焦）時不關，否則點標題或留白就會把卡片收掉。
function onFocusout(event: FocusEvent) {
  const next = event.relatedTarget as Node | null
  if (isMenuOpen.value && isPanelVisible.value && next && !headerRef.value?.contains(next)) closePanel(false)
}

// 首頁捲下去後點膠囊校徽：NuxtLink 指向目前路由不會導覽也不會捲動，改成瞬間回到頂端。
// 不用 smooth：紙頁轉場、布幕等捲動驅動效果會被快速重播一遍。修飾鍵（另開分頁）照常交給瀏覽器。
function onPillBrandClick(event: MouseEvent) {
  if (route.path !== '/' || !isPlainLeftClick(event)) return
  event.preventDefault()
  closeMenu()
  window.scrollTo({ top: 0, behavior: 'auto' })
  // 鍵盤按 Enter（detail 為 0）：回頂後膠囊會隱藏、焦點掉回 body，下一個 Tab 會跳到頁面中段；
  // 改交給頁首列看得到的校徽。滑鼠與觸控不移焦點，免得出現焦點框。
  if (event.detail === 0) {
    updateHeaderState()
    nextTick(() => headerTopRef.value?.querySelector<HTMLElement>('.brand')?.focus({ preventScroll: true }))
  }
}

let desktopQuery: MediaQueryList | null = null
function onDesktopChange() {
  closeMenu()
  isNarrow.value = !desktopQuery?.matches
  measureNav()
  headerState.value = 'hero'
  nextTick(updateHeaderState)
}

// 手機選單（膠囊選單卡或展開列下拉）開著時鎖住背景捲動；桌機的選單卡不鎖。
watch([isMenuOpen, isNarrow], ([open, narrow]) => {
  document.documentElement.classList.toggle('menu-locked', open && narrow)
})

watch(
  () => route.path,
  () => {
    closeMenu()
    headerState.value = 'hero'
    nextTick(updateHeaderState)
  }
)

onMounted(() => {
  desktopQuery = window.matchMedia('(min-width: 901px)')
  desktopQuery.addEventListener('change', onDesktopChange)
  isNarrow.value = !desktopQuery.matches
  measureNav()
  void document.fonts?.ready.then(measureNav)
  updateHeaderState()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onResize, { passive: true })
  window.addEventListener('keydown', onKeydown)
  document.addEventListener('pointerdown', onPointerdown)
})

onUnmounted(() => {
  cancelScrollFrame(headerTask)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('pointerdown', onPointerdown)
  desktopQuery?.removeEventListener('change', onDesktopChange)
  clearTimeout(panelHideTimer)
  clearTimeout(panelFocusTimer)
  document.documentElement.classList.remove('menu-locked')
})

const campuses = computed(() => props.content.campuses)
const bookTo = '/visit'
// 後台可編輯的主選單；外部連結（https）另開分頁並標 ↗。
const primaryNav = computed(() => props.content.siteMeta.primaryNav.flatMap((item) => {
  const link = siteLink(item.href)
  return link ? [{ ...item, ...link }] : []
}))
const headerPhone = computed(() => props.content.siteMeta.headerPhone)
// 機構社群：只渲染通過 httpsUrl 的連結，href 綁驗證過的值（後台存檔已驗證，這裡防 fixture 或舊資料有怪網址）。
const institutionSocials = computed(() => (props.content.siteMeta.socialLinks ?? []).flatMap((social) => {
  const url = httpsUrl(social.url)
  return url ? [{ ...social, url }] : []
}))
// 預設顯示家長上次自己選的那一校（cookie ivy_campus，SSR 就讀得到）；沒記住才照 headerPhone 對應的那一校，
// 對不到（五校介紹改了號碼、那一校停用）就用第一校：停在 headerPhone 會一直顯示舊號碼（2026-12-24）。
const remembered = useRememberedCampus()
const campusKeys = computed(() => campuses.value.map(campus => campus.key))
const chosenCampus = computed(() => remembered.recall(campusKeys.value))
// 滑鼠滑過只是預覽；點選之後到下次打開選單前，滑過不再換校（滑鼠往電話移動會經過別校），
// 頁面其他地方選了校也以選的為準。
const hoveredCampus = ref<string | null>(null)
let campusPinned = false
const menuCampusKey = computed(() => hoveredCampus.value ?? chosenCampus.value)
watch(chosenCampus, () => { hoveredCampus.value = null })
function chooseMenuCampus(key: string) {
  campusPinned = true
  hoveredCampus.value = null
  remembered.remember(key, campusKeys.value)
}
const contactCampus = computed(() =>
  campuses.value.find(campus => campus.key === menuCampusKey.value)
  ?? campuses.value.find(campus => campus.phone === headerPhone.value.number)
  ?? campuses.value[0]
)
// 參觀專線只出現選中那一校的電話（2026-11-13 使用者）：上面五校是切換，電話與社群都跟著那一校。
// 11-12 改過五校並列（怕家長以為只有一支電話），11-13 五校改成一眼看得出是切換之後改回一校一行。
const menuPhone = computed(() => contactCampus.value
  ? { number: contactCampus.value.phone?.trim() ?? '', note: `${contactCampus.value.name}參觀專線` }
  : headerPhone.value
)
const campusSocials = computed(() => getCampusSocials(contactCampus.value, institutionSocials.value))
const campusSocialLinks = computed(() => campusSocials.value.filter((social) => social.url))

function onCampusPointerEnter(event: PointerEvent, key: string) {
  if (event.pointerType === 'mouse' && !campusPinned) hoveredCampus.value = key
}
// 後台增減選單項目（預覽）時重量一次
watch(() => primaryNav.value.length, () => nextTick(measureNav))
</script>

<template>
  <header
    ref="headerRef"
    class="header"
    data-cta-entry="header"
    :class="{ 'is-hero-page': hero, 'is-scrolled': isScrolled, 'is-pill-nav': usePanel, 'is-nav-collapsed': navCollapsed, 'is-booking': isBookingPage }"
    :data-state="usePanel ? headerState : undefined"
    :data-menu="isMenuOpen ? 'open' : 'closed'"
    @focusout="onFocusout"
  >
    <!-- 窄螢幕選單卡外的透明遮罩：點卡外只關選單，不會同時點到底下的內容。
         必須是 header 第一個子元素＋z-index:-1，才不會蓋住首屏頁首的預約鈕與 ✕（header 自成堆疊脈絡）。 -->
    <div v-if="isNarrow && isMenuOpen" class="menu-scrim" aria-hidden="true" @click="closePanel(false)" />
    <div ref="headerTopRef" class="container header-top">
      <!-- 可及名稱直接用可見文字＋隱藏字尾，不另寫 aria-label，避免與可見文字不一致（label-content-name-mismatch）。 -->
      <NuxtLink class="brand" to="/">
        <svg class="brand-crest" viewBox="30 26 124 132" width="48" height="51" aria-hidden="true" focusable="false">
          <image href="/assets/logo.webp" width="552" height="192" filter="url(#logo-colour-cutout)" />
        </svg>
        <span class="brand-copy">
          <span class="brand-name">{{ content.siteMeta.brandName }}</span>
          <span class="brand-english" lang="en">
            <span>Ivy</span> <span>Educational</span> <span>Institution</span>
          </span>
        </span>
        <span class="sr-only">，回首頁</span>
      </NuxtLink>
      <nav id="navigation" class="navigation" :class="{ open: isMenuOpen && !usePanel }" aria-label="主要導覽">
        <div class="nav-inner">
          <a
            v-for="item in primaryNav"
            :key="item.href"
            :href="item.href"
            :target="item.external ? '_blank' : undefined"
            :rel="item.external ? 'noopener noreferrer' : undefined"
            :aria-current="route.path === item.href ? 'page' : undefined"
          >
            <span class="nav-zh">{{ item.label }}<template v-if="item.external"> ↗<span class="sr-only">（另開新視窗）</span></template></span>
            <span v-if="item.labelEn" class="header-en" lang="en">{{ item.labelEn }}</span>
          </a>
        </div>
      </nav>
      <div class="header-actions">
        <NuxtLink class="button primary header-book" :to="bookTo">
          <svg class="icon" aria-hidden="true" focusable="false"><use href="#i-calendar-check" /></svg>
          <span class="header-label">
            <span>{{ content.booking.ctaLabel }}</span>
            <span class="header-en" lang="en">{{ content.booking.ctaLabelEn }}</span>
          </span>
        </NuxtLink>
        <button
          id="menu-toggle"
          ref="menuToggleRef"
          class="menu-toggle"
          type="button"
          :aria-expanded="usePanel ? isPanelVisible : isMenuOpen"
          :aria-controls="usePanel ? 'menu-panel' : 'navigation'"
          :aria-label="toggleLabel"
          @click="onToggleClick('menu')"
        >
          <span /><span />
        </button>
      </div>
    </div>
    <div ref="pillRef" class="header-pill">
      <NuxtLink class="pill-brand" to="/" @click="onPillBrandClick">
        <span class="pill-crest">
          <svg class="brand-crest" viewBox="30 26 124 132" width="34" height="36" aria-hidden="true" focusable="false">
            <image href="/assets/logo.webp" width="552" height="192" filter="url(#logo-colour-cutout)" />
          </svg>
        </span>
        <!-- 膠囊在手機只露校徽、桌機才顯示品牌名；可及名稱固定由隱藏文字提供，可見文字設 aria-hidden 避免重複朗讀。 -->
        <span class="pill-name" aria-hidden="true">{{ content.siteMeta.brandName }}<small lang="en">Ivy Educational Institution</small></span>
        <span class="sr-only">{{ content.siteMeta.brandName }}，回首頁</span>
      </NuxtLink>
      <div class="pill-actions">
        <span class="pill-divider" aria-hidden="true" />
        <button
          id="pill-menu-toggle"
          ref="pillToggleRef"
          class="menu-toggle pill-menu"
          type="button"
          :aria-expanded="isPanelVisible"
          aria-controls="menu-panel"
          :aria-label="`選單 Menu，${toggleLabel}`"
          @click="onToggleClick('pill')"
        >
          <span class="menu-lines" aria-hidden="true"><span /><span /></span>
          <span class="menu-word" aria-hidden="true">選單<small lang="en">Menu</small></span>
        </button>
        <NuxtLink class="pill-book" :to="bookTo">
          <svg class="icon" aria-hidden="true" focusable="false"><use href="#i-calendar-check" /></svg>
          {{ content.booking.ctaLabel }}
        </NuxtLink>
      </div>
    </div>
    <div
      ref="panelRef"
      class="menu-panel"
      data-cta-entry="menu"
      id="menu-panel"
      :class="{ 'is-open': isPanelAnimating }"
      :hidden="!isPanelVisible"
      @click="onPanelClick"
    >
      <div class="menu-heading">
        <p>探索常春藤</p>
        <span aria-hidden="true" />
      </div>
      <nav class="menu-links" aria-label="導覽選單">
        <a
          v-for="(item, index) in primaryNav"
          :key="item.href"
          :href="item.href"
          :target="item.external ? '_blank' : undefined"
          :rel="item.external ? 'noopener noreferrer' : undefined"
          :aria-current="route.path === item.href ? 'page' : undefined"
        >
          <span class="menu-link-number" aria-hidden="true">{{ String(index + 1).padStart(2, '0') }}</span>
          <span class="menu-link-copy">
            <span>{{ item.label }}<span v-if="item.external" class="sr-only">（另開新視窗）</span></span>
            <small v-if="item.labelEn" lang="en">{{ item.labelEn }}</small>
          </span>
          <svg class="icon" aria-hidden="true" focusable="false"><use :href="item.external ? '#i-arrow-up-right' : '#i-arrow-right'" /></svg>
        </a>
      </nav>
      <div class="menu-campuses">
        <p id="menu-campuses-label">找到你的校園</p>
        <!-- 五校只切換（2026-11-13 使用者：不要做成按鈕，單純切換就好）：滑過、點一下（或按 Enter）只換下方反白的參觀專線與社群；
             焦點經過不換：電話排在五校後面，Tab 往下一定會經過最後一校，選好的會被換掉（2026-12-24）。
             不再連到首頁五校區塊（10-29 的連結拿掉）。外觀是一列純文字，選中的那校畫底線，沒有底盤與反白方塊。 -->
        <div id="menu-campuses" role="group" aria-labelledby="menu-campuses-label">
          <button
            v-for="c in campuses"
            :key="c.key"
            type="button"
            :class="{ 'is-active': contactCampus?.key === c.key }"
            :aria-pressed="contactCampus?.key === c.key"
            @pointerenter="onCampusPointerEnter($event, c.key)"
            @click="chooseMenuCampus(c.key)"
          >
            <span>{{ c.name }}</span>
            <small>{{ c.district }}</small>
          </button>
        </div>
      </div>
      <div v-if="menuPhone.number || (contactCampus && campusSocialLinks.length)" class="menu-foot">
        <!-- 沒有號碼、沒有社群帳號的就不出現（2026-10-29）：原本寫「待園方提供」「待提供」，是上線前給審稿的字。 -->
        <a v-if="menuPhone.number" :data-campus-key="contactCampus?.key" class="menu-phone" :href="telHref(menuPhone.number)">
          <svg class="icon" aria-hidden="true" focusable="false"><use href="#i-phone" /></svg>
          <span><small>{{ menuPhone.note }}</small><strong>{{ menuPhone.number }}</strong></span>
          <svg class="icon menu-phone-arrow" aria-hidden="true" focusable="false"><use href="#i-arrow-up-right" /></svg>
        </a>
        <nav v-if="contactCampus && campusSocialLinks.length" class="menu-campus-socials" :aria-label="`${contactCampus.name}社群`">
          <template v-for="social in campusSocialLinks" :key="social.platform">
            <a class="menu-campus-social" :href="social.url!" :data-platform="social.platform" :data-contact-channel="social.platform" :data-campus-key="contactCampus.key" target="_blank" rel="noopener noreferrer" :aria-label="`${contactCampus.name} ${social.label}（另開新視窗）`">
              <svg class="icon" aria-hidden="true" focusable="false"><use :href="`#i-${social.platform}`" /></svg>
              <span>{{ social.label }}</span>
            </a>
          </template>
        </nav>
      </div>
      <div v-if="institutionSocials.length" class="menu-socials">
        <p id="menu-socials-label">機構社群</p>
        <nav aria-labelledby="menu-socials-label">
          <a v-for="social in institutionSocials" :key="social.url" :href="social.url" target="_blank" rel="noopener noreferrer">
            <svg class="icon" aria-hidden="true" focusable="false"><use :href="`#i-${social.platform}`" /></svg>
            <span>{{ social.label }}</span>
            <svg class="icon menu-social-external" aria-hidden="true" focusable="false"><use href="#i-arrow-up-right" /></svg>
            <span class="sr-only">（另開新視窗）</span>
          </a>
        </nav>
      </div>
    </div>
  </header>
</template>
