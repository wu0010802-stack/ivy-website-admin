<script setup lang="ts">
// 入學資訊頁主體：公開頁 pages/admission.vue 與草稿預覽 pages/preview.vue?page=admission 共用。
// 2026-09-28 改成「入學護照」（使用者從 design/admission-theme-directions-20260928/ 三個方向選 B），
// 跟其他分頁刻意不同：整頁是一本打開的護照，每走一步蓋一個章。防偽細紋（utils/guilloche.ts）只當紙張質感，
// 印章（components/PassportStamp.vue）是 aria-hidden 的裝飾，字都跟旁邊的內文重複；兩者都只在瀏覽器端出現，
// 沒有 JS 時版面與文字照常。蓋章動作用 GSAP（utils/admission-motion.ts，只有這頁動態載入），減少動態時直接在紙上。
// 同日裁定延續：這頁不放預約參觀（預約入口只留頁首金色鈕）；分班是成長軌道邏輯（生日 → 一句話答案 →
// 五格學年度欄位，寶貝那格蓋章 → 點格看出生區間），規則在 utils/admission-classes.ts；老師叮嚀不用翻面就看得到。
// 內容（步驟、須知、金額、退費）由後台 admission_content 管理；區塊大標、印章上的固定字寫在這裡。
// 2026-11-03：第 5 頁「收退費辦法」收進最後一章「常見問題」（utils/admission-faq.ts）：補助那題預設打開，
// 退費條款變成一題、預設收合；津貼表、補助券、退費條款照樣讀後台內容。
// 2026-11-10 UI/UX：章節頭改單欄、刪兩句空話；流程「第 N 格」改「第 N 步」；分班工具空狀態不寫操作說明、
// 還沒滿 2 歲那句不斷在「2／歲」、出生區間標西元；學費那題列各校電話。規則見 DESIGN.md 最上面一段。
// 2026-11-13 細修：生日改年／月／日三個下拉（民國、西元並列）；問答展開收合有高度補間；列印時整頁攤開。
import { getCurrentInstance, onBeforeMount } from 'vue'
import { admissionHeroImage, responsiveImage } from '~/utils/responsive-image'
import { academicYear, CLASS_BY_OFFSET, classPlan, classRanges, classTable, parseBirthday, taipeiYmd, typeBirthNumber } from '~/utils/admission-classes'
import { bandPaths, rosettePaths, type RosetteKind } from '~/utils/guilloche'
import { splitStampText } from '~/utils/passport-stamp'
import { splitTrailingParen } from '~/utils/cjkWrap'
import { createAdmissionMotion, observeStamps, type AdmissionMotion } from '~/utils/admission-motion'
import { ADMISSION_FAQ, admissionFaqVisible, type AdmissionFaqItem } from '~/utils/admission-faq'
import type { AdmissionContent, Campus } from '~/types/site-content'
import { classActionKey, countEngagementAction } from '~/utils/engagement'
import { telHref } from '~/utils/tel-href'

// campuses 給常見問題「怎麼預約參觀」列各校電話；沒傳時那一題只有文字。
const props = defineProps<{ admission: AdmissionContent; campuses?: Campus[] }>()
const admission = computed(() => props.admission)
const hero = admissionHeroImage()
const pad2 = (n: number) => String(n).padStart(2, '0')
/** 首屏那一句照「；。！？」切成幾段，每段盡量不拆行（樣式 .ap-phrase）；後台改了文字也照同一個規則切。 */
const noticePhrases = computed(() => admission.value.notice.match(/[^；。！？]+[；。！？]*/g) ?? [admission.value.notice])

// ---------- 目錄：章節＝護照內頁（第 2 頁起） ----------
const hasNewcomerExtras = computed(() => {
  const a = admission.value
  return a.uniformWeek.length > 0 || a.pickupNotes.length > 0 || a.registrationNotes.length > 0
})
// 新生準備的標題：結尾括號另包一段整段換行（splitTrailingParen）
const phaseTitles = computed(() => admission.value.phases.map(phase => splitTrailingParen(phase.title)))
const showNewcomer = computed(() => admission.value.phases.length > 0 || hasNewcomerExtras.value)

// ---------- 常見問題：讀後台內容的題目，內容清空就整題拿掉 ----------
const phones = computed(() => (props.campuses ?? []).filter((campus) => campus.phone))
const faqVisible = (item: AdmissionFaqItem) => admissionFaqVisible(item, admission.value)
const faqHiddenAnchors = computed(() => new Set(ADMISSION_FAQ.flatMap((group) => group.items).filter((item) => !faqVisible(item)).map((item) => `#${item.id}`)))
const faqGroups = computed(() => ADMISSION_FAQ.map((group) => ({
  ...group,
  items: group.items.filter(faqVisible).map((item) => ({
    ...item,
    // 新生準備整章被清空、或連到的那一題被拿掉時，不留點了沒反應的錨點
    link: item.link && ((item.link.href === '#newcomer' && !showNewcomer.value) || faqHiddenAnchors.value.has(item.link.href)) ? undefined : item.link
  }))
})).filter((group) => group.items.length > 0))
const faqCount = computed(() => faqGroups.value.reduce((sum, group) => sum + group.items.length, 0))

// 目錄與章節同一個條件：後台把新生須知全部清空時，目錄也一起拿掉，不留點了沒反應的錨點。
const chapters = computed(() => [
  { id: 'process', label: '入學流程', hint: `${admission.value.steps.length} 個步驟` },
  { id: 'classes', label: '分班對照', hint: '輸入生日查班別' },
  ...(showNewcomer.value ? [{ id: 'newcomer', label: '新生準備', hint: '必備品與叮嚀' }] : []),
  { id: 'faq', label: '常見問題', hint: `轉園、補助、退費等 ${faqCount.value} 題` }
].map((chapter, i) => ({ ...chapter, no: pad2(i + 1), page: i + 2 })))
const chapterOf = (id: string) => chapters.value.find((chapter) => chapter.id === id)

// ---------- 02 分班對照：資料頁（成長軌道） ----------
const currentYear = academicYear(taipeiYmd())
const years = [currentYear, currentYear + 1]
const rows = classTable(years)
// 五格＝幼幼班（offset 3）到小一（offset 7）；age 是當年 9/1 前滿幾歲；順序與 classPlan().rows 相同。
const stations = [3, 4, 5, 6, 7].map((offset) => ({ offset, name: CLASS_BY_OFFSET[offset]!, age: offset - 1, ranges: classRanges(offset, years) }))
// 生日：年／月／日三個下拉（2026-11-13）。原生日期欄在手機上是月曆，要回推 2～6 年得先知道點月曆標題才能換年，
// 不然就是一個月一個月往回翻；接送的阿公阿嬤又習慣講民國年。年份只有十個（明年的預產期到已上小學），
// 民國在前、西元在括號裡，跟整頁「115 學年度（2026 年 8 月）」的寫法一致。三格都選了才出答案，中途不報錯。
const today = taipeiYmd()
const birthYears = Array.from({ length: today.year + 1 - (currentYear + 1911 - 8) + 1 }, (_, i) => today.year + 1 - i)
const birthYear = ref<number | null>(null)
const birthMonth = ref<number | null>(null)
const birthDay = ref<number | null>(null)
/** 那個月有幾天；還沒選年就先當閏年（2 月給到 29，選了平年再收）。 */
const birthDays = computed(() => (birthMonth.value ? new Date(Date.UTC(birthYear.value ?? 2024, birthMonth.value, 0)).getUTCDate() : 31))
// 先選了 31 日再把月份換成小月：日那一格清掉重選，不偷偷改成別的日子。
watch(birthDays, (max) => { if (birthDay.value && birthDay.value > max) birthDay.value = null })
const birthday = computed(() => (birthYear.value && birthMonth.value && birthDay.value ? `${birthYear.value}-${pad2(birthMonth.value)}-${pad2(birthDay.value)}` : ''))
// 鍵盤打數字選年月日（utils/admission-classes.ts 的 typeBirthNumber）；停 1 秒或換一格就重新算。
let typed = ''
let typedIn: EventTarget | null = null
let typedAt = 0
function onBirthKey(event: KeyboardEvent, part: 'year' | 'month' | 'day') {
  if (!/^\d$/.test(event.key) || event.ctrlKey || event.metaKey || event.altKey) return
  event.preventDefault()
  if (typedIn !== event.currentTarget || event.timeStamp - typedAt > 1000) typed = ''
  typedIn = event.currentTarget
  typedAt = event.timeStamp
  const target = { year: birthYear, month: birthMonth, day: birthDay }[part]
  const numbers = part === 'year' ? birthYears : Array.from({ length: part === 'month' ? 12 : birthDays.value }, (_, i) => i + 1)
  const result = typeBirthNumber(typed, event.key, numbers.map((value) => ({ value, keys: part === 'year' ? [String(value - 1911), String(value)] : [String(value), pad2(value)] })))
  typed = result.typed
  if (result.value !== null) target.value = result.value
}
const plan = computed(() => {
  const birth = parseBirthday(birthday.value)
  return birth ? classPlan(birth, currentYear) : null
})
const selected = ref(0)
watch(plan, (value) => { if (value) selected.value = value.position })
// 內容興趣統計：試算查到哪個班別（只記班別，不記生日）。打字途中的日期會連續變，停 1.5 秒才記。
// 查一次算一次：同一頁查了兩個同班別的孩子算兩次（PR #70 審查）。
let classTimer: ReturnType<typeof setTimeout> | undefined
watch(plan, (value) => {
  clearTimeout(classTimer)
  const key = value ? classActionKey(value.status, value.position) : null
  if (key) classTimer = setTimeout(() => countEngagementAction(key), 1500)
})
onBeforeUnmount(() => clearTimeout(classTimer))
const selectedStation = computed(() => stations[selected.value]!)
/** 出生區間（offset 班、year 學年度）是不是寶貝那一屆。 */
const isMine = (offset: number, year: number) => plan.value?.cohort === year - offset
function slotState(i: number) {
  const row = plan.value?.rows[i]
  return !row ? undefined : row.current ? 'current' : row.past ? 'past' : 'future'
}
// 班別按鈕的名稱直接用按鈕裡的字（2026-11-13，原本另寫 aria-label，跟畫面上的字對不起來，語音控制念畫面上的字找不到按鈕）：
// 「幼幼班 2 歲 寶貝 114 學年度」，「寶貝」「（今年在這一格）」是只給報讀軟體的字。「今年在這一格」只給已經在讀幼兒園的孩子：
// 還沒到幼幼班（停在第一格）、已到國小年齡（停在小一）都不是今年讀的班。
const isThisYear = (i: number) => plan.value?.position === i && plan.value.status === 'enrolled'
// 大章：同一個答案不重蓋；換答案時舊章拿起、新章蓋下（key 換了，Transition 各自跑 leave／enter）。
// 「蓋章＝核准」的誤會：章上只寫「分班對照」，不寫「核定」「錄取」（2026-11-04 起也不寫「預計入學」，見下）。
const resultStamp = computed(() => {
  const p = plan.value
  if (!p) return null
  if (p.status === 'enrolled') return { key: `e-${p.cohort}`, ring: '常春藤幼兒園・分班對照', lines: [`${currentYear} 學年度`, p.rows[p.position]!.name], mode: 'label' as const, tone: 'red' as const }
  // 2026-11-04：還沒到幼幼班的孩子，滿 2 歲有名額就能入學（見 classPlan），章上不再寫「預計入學」，只標依分班表哪一年讀幼幼班。
  if (p.status === 'young') return { key: `y-${p.cohort}`, ring: '常春藤幼兒園・分班對照', lines: [`${p.cohort + 3} 學年度`, '幼幼班'], mode: 'label' as const, tone: 'red' as const }
  return { key: 's', ring: '常春藤幼兒園・分班對照', lines: ['已到', '國小年齡'], mode: 'pair' as const, tone: 'green' as const }
})
const babyTone = computed(() => (plan.value?.status === 'young' ? 'red' : 'green'))

// ---------- 03 新生準備 ----------
const PHASE_PHOTOS = [
  { name: 'day-lunch', alt: '兩個穿制服的男孩並肩坐著，捧著綠色小碗吃粽子' },
  { name: 'admission-hero', alt: '女孩站在逆光裡，抬頭笑開了嘴' }
]
/** 必備品勾選（不存）：勾起來那一行蓋「已備」小方章，取消就拿起。 */
const checked = ref<Record<string, boolean>>({})
/** 每天穿什麼：制服綠章、運動服紅章、便服虛線框；後台新增的其他穿著用綠章。 */
const WEAR_TONE: Record<string, 'green' | 'red' | 'outline'> = { 制服: 'green', 運動服: 'red', 便服: 'outline' }
const wearTone = (wear: string) => WEAR_TONE[wear] ?? 'green'

// ---------- 印章：瀏覽器端才出現 ----------
const root = ref<HTMLElement | null>(null)
let motion: AdmissionMotion | null = null
const stampsOn = ref(false)
const visaStamped = ref<boolean[]>([])
const visaDelay = ref<number[]>([])
const welcome = ref(false)
/** 簽證章：單數格朱紅方章，雙數格深綠圓章（環狀字），最後一步顏色反過來收尾。 */
const VISA_ROT = [-7, 5, -3, 6, -5, 3]
function visaStamp(i: number) {
  const last = i === admission.value.steps.length - 1
  const title = admission.value.steps[i]!.title
  return i % 2 === 0
    ? { kind: 'square' as const, text: title, tone: last ? 'green' as const : 'red' as const, size: 92 }
    : { kind: 'round' as const, ring: `常春藤入學・第 ${i + 1} 步`, lines: splitStampText(title), mode: 'pair' as const, tone: last ? 'red' as const : 'green' as const, size: 112 }
}
function onPress(el: Element, done: () => void) {
  if (!motion) return done()
  motion.press(el, done, Number((el as HTMLElement).dataset.delay || 0))
}
function onLift(el: Element, done: () => void) {
  if (!motion) return done()
  motion.lift(el, done)
}

// ---------- 防偽細紋：瀏覽器端依容器寬度算 ----------
const bands = ref<Record<string, { width: number; paths: string[] }>>({})
const rosettes = ref<Record<string, { size: number; paths: string[] }>>({})
function drawGuilloche() {
  if (!root.value) return
  const bandHosts = Array.from(root.value.querySelectorAll<HTMLElement>('[data-band]'), (host) => ({ key: host.dataset.band!, width: Math.ceil(host.clientWidth) }))
  const rosetteHosts = Array.from(root.value.querySelectorAll<HTMLElement>('[data-rosette]'), (host) => ({
    key: host.dataset.key!,
    kind: host.dataset.rosette as RosetteKind,
    size: Math.round(Math.min(Math.max(host.clientWidth, 200), 760))
  }))
  // 細紋只看寬度與尺寸。手機捲動時網址列收合、展開也會發 resize（只有高度變），這時算出來的路徑跟現在一模一樣：
  // 不重算（hero 玫瑰紋上萬個點），也不換 ref（換了整個元件要重新 render）（2026-11-05）。
  const sameBands = Object.keys(bands.value).length === bandHosts.length && bandHosts.every(({ key, width }) => bands.value[key]?.width === width)
  const sameRosettes = Object.keys(rosettes.value).length === rosetteHosts.length && rosetteHosts.every(({ key, size }) => rosettes.value[key]?.size === size)
  if (sameBands && sameRosettes) return
  const nextBands: Record<string, { width: number; paths: string[] }> = {}
  bandHosts.forEach(({ key, width }) => { nextBands[key] = { width, paths: bandPaths(width) } })
  const nextRosettes: Record<string, { size: number; paths: string[] }> = {}
  rosetteHosts.forEach(({ key, kind, size }) => { nextRosettes[key] = { size, paths: rosettePaths(kind, size) } })
  bands.value = nextBands
  rosettes.value = nextRosettes
}

let disposed = false
let stopObserving: (() => void) | undefined
let welcomeTimer: number | undefined
let resizeTimer: number | undefined
function onResize() {
  window.clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(drawGuilloche, 150)
}
/** 網址帶常見問題的錨點（#faq-refund、舊連結 #fees）就把那一題打開。 */
// 2026-11-04 轉園與學期中入學合成一題（#faq-transfer），11-03 上線的 #faq-midterm 舊連結落到同一題。
const FAQ_ALIASES: Record<string, string> = { 'faq-midterm': 'faq-transfer' }
function openFaqFromHash() {
  const raw = decodeURIComponent(location.hash.slice(1))
  const id = FAQ_ALIASES[raw] ?? raw
  if (id !== raw) document.getElementById(id)?.scrollIntoView()
  openFaq(id)
}
/** 頁內連到某一題（「看費用怎麼算」）也直接打開：網址已經是同一個錨點時不會有 hashchange，收起來的題目就打不開（2026-12-24）。 */
function openFaq(id: string) {
  const target = id ? document.getElementById(id) : null
  if (target instanceof HTMLDetailsElement && root.value?.contains(target)) target.open = true
}
/** 列印（2026-11-13）：家長會把必備品、須知、退費印出來。印之前把收合的問答與對照表攤開，印完收回原狀；版面在樣式表的 @media print。 */
let openedForPrint: HTMLDetailsElement[] = []
function onBeforePrint() {
  openedForPrint = Array.from(root.value?.querySelectorAll<HTMLDetailsElement>('details:not([open])') ?? [])
  openedForPrint.forEach((details) => { details.open = true })
}
function onAfterPrint() {
  openedForPrint.forEach((details) => { details.open = false })
  openedForPrint = []
}
// 網路慢時，伺服器輸出的欄位在程式接手前就能操作；接手會用初始值蓋掉家長選好的生日、勾選與開合（2027-01-01）。
// 接手前先記下畫面上的樣子，掛上之後再放回去（在接手當下就改狀態，畫面會和伺服器輸出的對不起來）。
let restoreEarlyInput: (() => void) | null = null
const instance = getCurrentInstance()
onBeforeMount(() => {
  // 接手伺服器畫面時才有現成的元素；站內換頁進來是 null
  const page = instance?.vnode.el
  if (!(page instanceof HTMLElement)) return
  const picked = ['year', 'month', 'day'].map((part) => Number(page.querySelector<HTMLSelectElement>(`#birthday-${part}`)?.value) || null)
  const ticked: Record<string, boolean> = {}
  page.querySelectorAll('.ap-phase').forEach((phase, p) => phase.querySelectorAll<HTMLInputElement>('.ap-bring input').forEach((input, i) => { if (input.checked) ticked[`${p}-${i}`] = true }))
  const folds = Array.from(page.querySelectorAll<HTMLDetailsElement>('.ap-faq details'), (details) => ({ details, open: details.open }))
  restoreEarlyInput = () => {
    ;[birthYear.value, birthMonth.value, birthDay.value] = picked as [number | null, number | null, number | null]
    checked.value = ticked
    folds.forEach(({ details, open }) => { details.open = open })
  }
})
onMounted(async () => {
  restoreEarlyInput?.()
  drawGuilloche()
  window.addEventListener('resize', onResize)
  window.addEventListener('beforeprint', onBeforePrint)
  window.addEventListener('afterprint', onAfterPrint)
  openFaqFromHash()
  window.addEventListener('hashchange', openFaqFromHash)
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  // gsap 只在這頁動態載入；載入失敗就不做動作，印章直接出現
  const loaded = reducedMotion ? null : await import('gsap').then(({ gsap }) => createAdmissionMotion(gsap)).catch(() => null)
  if (disposed) { loaded?.destroy(); return }
  motion = loaded
  stampsOn.value = true
  if (!motion || !('IntersectionObserver' in window)) {
    visaStamped.value = admission.value.steps.map(() => true)
    welcome.value = true
    return
  }
  await nextTick()
  const hosts = Array.from(root.value?.querySelectorAll('.ap-visa-stamp') ?? [])
  stopObserving = observeStamps(hosts, (index, delay) => {
    visaDelay.value[index] = delay
    visaStamped.value[index] = true
  })
  welcomeTimer = window.setTimeout(() => { welcome.value = true }, 450)
})
onBeforeUnmount(() => {
  disposed = true
  stopObserving?.()
  window.clearTimeout(welcomeTimer)
  window.clearTimeout(resizeTimer)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('beforeprint', onBeforePrint)
  window.removeEventListener('afterprint', onAfterPrint)
  window.removeEventListener('hashchange', openFaqFromHash)
  motion?.destroy()
})
</script>

<template>
  <main id="main" ref="root" tabindex="-1" class="ap" data-cta-entry="admission">
    <!-- 印泥質感：邊緣微抖（displacement）＋少量沒吃到墨的斑點（noise 遮罩）。所有印章共用。 -->
    <svg class="ap-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="ap-ink" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" result="grain" />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency="0.32" numOctaves="3" seed="11" result="spots" />
          <feColorMatrix in="spots" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -6 0 0 0 4.4" result="mask" />
          <feComposite in="rough" in2="mask" operator="in" />
        </filter>
        <filter id="ap-bleed" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
    </svg>

    <!-- 第 1 頁：打開的護照跨頁。左頁照片、右頁標題；外框的深綠是封面。 -->
    <section class="ap-hero" data-track-section="hero" aria-labelledby="admission-title">
      <div class="ap-passport">
        <div class="ap-spread">
          <div class="ap-page ap-page-photo">
            <div class="ap-runhead"><span>常春藤入學護照</span><span>第 1 頁</span></div>
            <figure class="ap-photo">
              <div class="ap-photo-frame">
                <ResponsivePicture v-bind="hero" alt="兩個男孩手牽著手，在早晨的陽光裡笑開了" loading="eager" fetchpriority="high" />
              </div>
              <figcaption>早上到校，牽起好朋友的手。</figcaption>
              <div class="ap-stamp-host ap-welcome">
                <Transition :css="false" @enter="onPress" @leave="onLift">
                  <PassportStamp v-if="welcome" kind="round" ring="常春藤幼兒園・入學護照" :lines="['歡迎', '入學']" mode="pair" tone="green" :size="128" :rot="-12" />
                </Transition>
              </div>
            </figure>
          </div>
          <div class="ap-page ap-page-title">
            <div class="ap-rosette-host" data-rosette="hero" data-key="hero" aria-hidden="true">
              <svg v-if="rosettes.hero" class="ap-rosette" :viewBox="`0 0 ${rosettes.hero.size} ${rosettes.hero.size}`" focusable="false"><path v-for="(d, i) in rosettes.hero.paths" :key="i" :d="d" /></svg>
            </div>
            <div class="ap-runhead"><span>持照人：寶貝與爸爸媽媽</span><span>第 1 頁</span></div>
            <h1 id="admission-title">從參觀到開學<br>一步一步來</h1>
            <p v-if="admission.intro" class="ap-lede">{{ admission.intro }}</p>
            <a class="ap-action" href="#birthday-tool">查寶貝讀哪一班<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow-down" /></svg></a>
            <!-- 一句一段（.ap-phrase，2026-11-13）：折行落在「；」「。」後面，不把「育兒津貼／依最新政策」拆在兩行、也不留「插班。」孤字 -->
            <p v-if="admission.notice" class="ap-notice"><span><span v-for="(phrase, i) in noticePhrases" :key="i" class="ap-phrase">{{ phrase }}</span></span></p>
          </div>
        </div>
        <p class="ap-cover-mark" aria-hidden="true">常春藤入學護照</p>
      </div>

      <nav class="ap-toc" aria-labelledby="ap-toc-title">
        <p id="ap-toc-title" class="ap-toc-title">目錄</p>
        <ol>
          <li v-for="chapter in chapters" :key="chapter.id">
            <a :href="`#${chapter.id}`">
              <span class="ap-toc-head"><span class="ap-toc-no" lang="en">{{ chapter.no }}</span><b>{{ chapter.label }}</b></span>
              <span class="ap-toc-hint">{{ chapter.hint }}</span>
              <span class="ap-leader" aria-hidden="true" />
              <span class="ap-toc-page">第 {{ chapter.page }} 頁</span>
            </a>
          </li>
        </ol>
      </nav>
    </section>

    <!-- 第 2 頁：簽證欄。每格捲進視窗時依序蓋一個章，每格只蓋一次。 -->
    <section id="process" data-track-section="process" class="ap-section ap-tint-page" aria-labelledby="process-title">
      <div class="ap-band-host" data-band="process" aria-hidden="true">
        <svg v-if="bands.process" class="ap-band" :viewBox="`0 0 ${bands.process.width} 24`" :width="bands.process.width" height="24" focusable="false"><path v-for="(d, i) in bands.process.paths" :key="i" :d="d" /></svg>
      </div>
      <div class="ap-wrap">
        <div class="ap-runhead"><span>{{ chapterOf('process')?.no }}・入學流程</span><span>第 {{ chapterOf('process')?.page }} 頁</span></div>
        <div class="ap-head">
          <h2 id="process-title">每走一步<br>就蓋一個章</h2>
        </div>
        <ol class="ap-visas">
          <li v-for="(step, i) in admission.steps" :key="i" class="ap-visa">
            <div class="ap-visa-head"><span class="ap-visa-no">第 {{ i + 1 }} 步</span><span v-if="step.when" class="ap-visa-when">{{ step.when }}</span></div>
            <h3>{{ step.title }}</h3>
            <p v-if="step.text">{{ step.text }}</p>
            <div class="ap-stamp-host ap-visa-stamp">
              <Transition :css="false" @enter="onPress" @leave="onLift">
                <PassportStamp v-if="stampsOn && visaStamped[i]" v-bind="visaStamp(i)" :rot="VISA_ROT[i % VISA_ROT.length]" :data-delay="visaDelay[i] ?? 0" />
              </Transition>
            </div>
          </li>
        </ol>
      </div>
    </section>

    <!-- 第 3 頁：資料頁。輸入生日，大章蓋下去；五格學年度欄位＝成長軌道。 -->
    <section id="classes" data-track-section="classes" class="ap-section ap-tint-alt" aria-labelledby="classes-title">
      <div class="ap-band-host" data-band="classes" aria-hidden="true">
        <svg v-if="bands.classes" class="ap-band" :viewBox="`0 0 ${bands.classes.width} 24`" :width="bands.classes.width" height="24" focusable="false"><path v-for="(d, i) in bands.classes.paths" :key="i" :d="d" /></svg>
      </div>
      <div class="ap-wrap">
        <div class="ap-runhead"><span>{{ chapterOf('classes')?.no }}・分班對照</span><span>第 {{ chapterOf('classes')?.page }} 頁</span></div>
        <div class="ap-head">
          <h2 id="classes-title">寶貝何時入學？</h2>
          <p>9 月 2 日到隔年 9 月 1 日出生的孩子，讀同一屆。</p>
        </div>
        <!-- 首屏「查寶貝讀哪一班」直接落在生日欄（2026-10-12）：落在章節開頭時，手機選完生日答案在畫面外。 -->
        <div id="birthday-tool" class="ap-datapage">
          <div class="ap-rosette-host" data-rosette="data" data-key="data" aria-hidden="true">
            <svg v-if="rosettes.data" class="ap-rosette" :viewBox="`0 0 ${rosettes.data.size} ${rosettes.data.size}`" focusable="false"><path v-for="(d, i) in rosettes.data.paths" :key="i" :d="d" /></svg>
          </div>
          <div class="ap-fields">
            <fieldset class="ap-field ap-birth">
              <legend>寶貝的生日</legend>
              <div class="ap-birth-box"><div class="ap-birth-row">
                <span class="ap-select ap-select-year">
                  <select id="birthday-year" v-model="birthYear" aria-label="出生年" autocomplete="off" @keydown="onBirthKey($event, 'year')">
                    <option :value="null" disabled>年</option>
                    <option v-for="year in birthYears" :key="year" :value="year">{{ year - 1911 }} 年（{{ year }}）</option>
                  </select>
                </span>
                <span class="ap-select">
                  <select id="birthday-month" v-model="birthMonth" aria-label="出生月" autocomplete="off" @keydown="onBirthKey($event, 'month')">
                    <option :value="null" disabled>月</option>
                    <option v-for="month in 12" :key="month" :value="month">{{ month }} 月</option>
                  </select>
                </span>
                <span class="ap-select">
                  <select id="birthday-day" v-model="birthDay" aria-label="出生日" autocomplete="off" @keydown="onBirthKey($event, 'day')">
                    <option :value="null" disabled>日</option>
                    <option v-for="day in birthDays" :key="day" :value="day">{{ day }} 日</option>
                  </select>
                </span>
              </div></div>
            </fieldset>
            <div class="ap-field ap-field-static">
              <span class="ap-label">今年學年度</span>
              <strong>{{ currentYear }} 學年度</strong>
              <small>{{ currentYear + 1911 }} 年 8 月起至隔年 7 月</small>
            </div>
            <div class="ap-answer" :class="{ empty: !plan }" aria-live="polite">
              <template v-if="plan">
                <p class="ap-answer-lead" :class="{ long: plan.status === 'young' && !!plan.turnsTwo && !plan.turnsTwo.reached }">
                  <template v-if="plan.status === 'enrolled'">{{ currentYear }} 學年度，<span class="ap-nowrap">寶貝讀<em>{{ plan.rows[plan.position]!.name }}</em>。</span></template>
                  <template v-else-if="plan.turnsTwo?.reached">寶貝<em>已經滿 2 歲</em>，<span class="ap-nowrap">有名額就可以來上學。</span></template>
                  <!-- 兩段各自不斷行（2026-11-10）：手機原本斷成「…滿 2／歲，之後／有名額就可以來上學。」；窄螢幕字級跟著欄寬縮（.ap-answer-lead.long） -->
                  <template v-else-if="plan.turnsTwo"><span class="ap-nowrap">寶貝 <em>{{ plan.turnsTwo.year }} 年 {{ plan.turnsTwo.month }} 月 {{ plan.turnsTwo.day }} 日</em>滿 2 歲，</span><span class="ap-nowrap">之後有名額就可以來上學。</span></template>
                  <template v-else>寶貝已到國小年齡囉。</template>
                </p>
                <ul v-if="plan.next.length" class="ap-answer-next">
                  <li v-for="line in plan.next" :key="line">{{ line }}</li>
                </ul>
              </template>
            </div>
          </div>
          <div class="ap-stampzone" :class="{ stamped: !!resultStamp }" aria-hidden="true">
            <div class="ap-stamp-host ap-result">
              <Transition :css="false" @enter="onPress" @leave="onLift">
                <PassportStamp v-if="stampsOn && resultStamp" :key="resultStamp.key" kind="round" :ring="resultStamp.ring" :lines="resultStamp.lines" :mode="resultStamp.mode" :tone="resultStamp.tone" :size="230" :rot="-9" data-delay="0.08" />
              </Transition>
            </div>
          </div>
          <ol class="ap-slots" :class="{ empty: !plan }" aria-label="班別">
            <li v-for="(station, i) in stations" :key="station.offset" class="ap-slot" :data-state="slotState(i)">
              <button type="button" :aria-pressed="selected === i" aria-controls="ap-detail" @click="selected = i">
                <span class="ap-slot-no" aria-hidden="true">{{ pad2(i + 1) }}</span>
                <span class="ap-slot-class">{{ station.name }}</span>
                <span class="ap-slot-age">{{ station.age }} 歲</span>
                <span class="ap-slot-year" :aria-hidden="plan ? undefined : 'true'"><span v-if="plan" class="ap-sr">寶貝</span><b>{{ plan ? plan.rows[i]!.year : '' }}</b><small>學年度</small><span v-if="isThisYear(i)" class="ap-sr">（今年在這一格）</span></span>
                <span class="ap-stamp-host ap-slot-mark">
                  <Transition :css="false" @enter="onPress" @leave="onLift">
                    <PassportStamp v-if="stampsOn && plan && plan.position === i" :key="babyTone" kind="round" :lines="['寶貝']" :tone="babyTone" :size="58" :rot="-10" data-delay="0.34" />
                  </Transition>
                </span>
              </button>
            </li>
          </ol>
          <div id="ap-detail" class="ap-detail">
            <div class="ap-detail-head">
              <h3>{{ selectedStation.name }}</h3>
              <p>{{ selectedStation.offset === 7 ? '國小一年級・' : '' }}當年 9 月 1 日（含）以前滿 {{ selectedStation.age }} 歲的孩子</p>
            </div>
            <div class="ap-ranges">
              <div v-for="(range, i) in selectedStation.ranges" :key="i" class="ap-range" :class="{ mine: isMine(selectedStation.offset, years[i]!) }">
                <span class="ap-label">{{ years[i] }} 學年度・{{ years[i]! + 1911 }} 年 8 月起</span>
                <strong>{{ range.roc }}</strong>
                <small>{{ range.ad }}</small>
                <span v-if="isMine(selectedStation.offset, years[i]!)" class="ap-range-mark">
                  <span class="ap-sr">寶貝的生日在這個區間</span>
                  <Transition :css="false" appear @enter="onPress" @leave="onLift">
                    <PassportStamp v-if="stampsOn" kind="oval" text="寶貝的生日在這" tone="green" :width="150" :height="44" :rot="-3" />
                  </Transition>
                </span>
              </div>
            </div>
          </div>
        </div>
        <details class="ap-table">
          <summary data-track-action="class_table"><span class="ap-pill">看完整對照表<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-plus" /></svg></span></summary>
          <div class="ap-table-wrap">
            <table>
              <caption>各班出生區間（民國年，下方為西元）</caption>
              <thead>
                <tr>
                  <th scope="col">班別</th>
                  <th v-for="year in years" :key="year" scope="col">{{ year }} 學年度<small>{{ year + 1911 }} 年 8 月起</small></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, j) in rows" :key="row.name">
                  <th scope="row">{{ row.name }}<small>{{ j + 2 }} 歲</small></th>
                  <td v-for="(range, i) in row.ranges" :key="i" :class="{ mine: isMine(j + 3, years[i]!) }"><span class="ap-cell">{{ range.roc }}<small>{{ range.ad }}</small></span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </section>

    <!-- 第 4 頁：新生準備。勾必備品時在那一行蓋「已備」小章；叮嚀直接看得到。 -->
    <section v-if="showNewcomer" id="newcomer" data-track-section="newcomer" class="ap-section ap-tint-page" aria-labelledby="newcomer-title">
      <div class="ap-band-host" data-band="newcomer" aria-hidden="true">
        <svg v-if="bands.newcomer" class="ap-band" :viewBox="`0 0 ${bands.newcomer.width} 24`" :width="bands.newcomer.width" height="24" focusable="false"><path v-for="(d, i) in bands.newcomer.paths" :key="i" :d="d" /></svg>
      </div>
      <div class="ap-wrap">
        <div class="ap-runhead"><span>{{ chapterOf('newcomer')?.no }}・新生準備</span><span>第 {{ chapterOf('newcomer')?.page }} 頁</span></div>
        <div class="ap-head">
          <!-- 「二部曲」是園方原文；後台的階段可以是 0–4 個，不是兩個時改用章名（2026-12-24） -->
          <h2 id="newcomer-title">{{ admission.phases.length === 2 ? '新生入學二部曲' : '新生準備' }}</h2>
        </div>
        <div v-if="admission.phases.length" class="ap-phases">
          <article v-for="(phase, p) in admission.phases" :key="p" class="ap-phase">
            <header class="ap-phase-head">
              <ResponsivePicture v-bind="responsiveImage(PHASE_PHOTOS[p % PHASE_PHOTOS.length]!.name, '(max-width: 760px) 96px, 132px')" :alt="PHASE_PHOTOS[p % PHASE_PHOTOS.length]!.alt" loading="lazy" />
              <div>
                <p class="ap-phase-tag"><span lang="en">{{ pad2(p + 1) }}</span>{{ phase.tag || '新生' }}</p>
                <!-- 括號兩邊各收半個字寬（.ap-paren，2026-11-13）：LINE Seed 的全形括號畫在字框正中間，行首又被 text-spacing-trim 收掉半格，
                     原本變成「(一開學 )」左緊右鬆。收完之後括號佔半格、左右對稱，整段換行時也貼齊上一行。 -->
                <h3>{{ phaseTitles[p]!.head }}<span v-if="phaseTitles[p]!.paren" class="ap-keep" :style="{ '--ap-keep-chars': Array.from(phaseTitles[p]!.paren).length - 1 }"><span class="ap-paren">（</span>{{ phaseTitles[p]!.paren.slice(1, -1) }}<span class="ap-paren">）</span></span></h3>
              </div>
            </header>
            <fieldset v-if="phase.items.length" class="ap-bring">
              <legend>寶貝必備品</legend>
              <label v-for="(item, i) in phase.items" :key="i">
                <input v-model="checked[`${p}-${i}`]" type="checkbox">
                <span class="ap-box" aria-hidden="true" />
                <span class="ap-item">{{ item }}</span>
                <span class="ap-stamp-host ap-done">
                  <Transition :css="false" @enter="onPress" @leave="onLift">
                    <PassportStamp v-if="checked[`${p}-${i}`]" kind="square" text="已備" tone="red" :size="46" :rot="-8 + ((p * 3 + i) % 4) * 2" />
                  </Transition>
                </span>
              </label>
            </fieldset>
            <template v-if="phase.tips.length">
              <h4>老師的叮嚀</h4>
              <ol class="ap-tips">
                <li v-for="(tip, i) in phase.tips" :key="i"><span class="ap-tip-no" aria-hidden="true">{{ i + 1 }}</span>{{ tip }}</li>
              </ol>
            </template>
          </article>
        </div>
        <div v-if="admission.uniformWeek.length" class="ap-week">
          <div class="ap-week-head">
            <h3>每天穿什麼</h3>
            <p v-if="admission.uniformNote">{{ admission.uniformNote }}</p>
          </div>
          <ol class="ap-days" :style="{ '--day-count': admission.uniformWeek.length }">
            <li v-for="(day, i) in admission.uniformWeek" :key="i">
              <span class="ap-day">{{ day.day }}</span>
              <span class="ap-wear">
                <PassportStamp kind="oval" :text="day.wear" :tone="wearTone(day.wear) === 'red' ? 'red' : 'green'" :outline="wearTone(day.wear) === 'outline'" :width="104" :height="50" :rot="-4" />
                <span class="ap-sr">{{ day.wear }}</span>
              </span>
            </li>
          </ol>
        </div>
        <div v-if="admission.pickupNotes.length || admission.registrationNotes.length" class="ap-notices">
          <article v-if="admission.pickupNotes.length" class="ap-notice-page">
            <h3>接送安全</h3>
            <ol class="ap-clauses">
              <li v-for="(note, i) in admission.pickupNotes" :key="i"><span class="ap-clause-mark">第 {{ i + 1 }} 點</span><span>{{ note }}</span></li>
            </ol>
          </article>
          <article v-if="admission.registrationNotes.length" class="ap-notice-page">
            <h3>註冊須知</h3>
            <ol class="ap-clauses">
              <li v-for="(note, i) in admission.registrationNotes" :key="i"><span class="ap-clause-mark">第 {{ i + 1 }} 點</span><span>{{ note }}</span></li>
            </ol>
          </article>
        </div>
      </div>
    </section>

    <!-- 第 5 頁：常見問題（2026-11-03）。原本的收退費整章收進來：補助那題預設打開（補助券、津貼表），
         退費條款收成一題、預設收合。問答文字在 utils/admission-faq.ts，津貼、補助、退費照樣讀後台內容。 -->
    <section id="faq" data-track-section="faq" class="ap-section ap-tint-alt" aria-labelledby="faq-title">
      <div class="ap-band-host" data-band="faq" aria-hidden="true">
        <svg v-if="bands.faq" class="ap-band" :viewBox="`0 0 ${bands.faq.width} 24`" :width="bands.faq.width" height="24" focusable="false"><path v-for="(d, i) in bands.faq.paths" :key="i" :d="d" /></svg>
      </div>
      <div class="ap-wrap">
        <div class="ap-runhead"><span>{{ chapterOf('faq')?.no }}・常見問題</span><span>第 {{ chapterOf('faq')?.page }} 頁</span></div>
        <div class="ap-head">
          <h2 id="faq-title">爸媽常問的事</h2>
        </div>
        <div class="ap-faq">
          <section v-for="(group, g) in faqGroups" :key="group.title" class="ap-faq-group" :aria-labelledby="`ap-faq-group-${g}`">
            <h3 :id="`ap-faq-group-${g}`">{{ group.title }}</h3>
            <ul class="ap-faq-list">
              <li v-for="item in group.items" :key="item.id">
                <details :id="item.id" :open="item.open">
                  <summary :data-track-action="`faq_${item.id.replace(/^faq-/, '')}`">
                    <span class="ap-faq-mark" aria-hidden="true">問</span>
                    <span class="ap-faq-q">{{ item.q }}</span>
                    <svg class="icon" aria-hidden="true" focusable="false"><use href="#i-plus" /></svg>
                  </summary>
                  <div class="ap-faq-a">
                    <span class="ap-faq-mark ap-faq-mark-a" aria-hidden="true">答</span>
                    <div class="ap-faq-body">
                      <p v-for="(line, l) in item.a" :key="l">{{ line }}</p>

                      <template v-if="item.slot === 'allowance'">
                        <ul v-if="admission.subsidies.length" class="ap-coupons">
                          <li v-for="(subsidy, i) in admission.subsidies" :key="i" class="ap-coupon">
                            <div class="ap-coupon-main">
                              <div class="ap-rosette-host ap-coupon-rosette" data-rosette="coupon" :data-key="`coupon-${i}`" aria-hidden="true">
                                <svg v-if="rosettes[`coupon-${i}`]" class="ap-rosette" :viewBox="`0 0 ${rosettes[`coupon-${i}`]!.size} ${rosettes[`coupon-${i}`]!.size}`" focusable="false"><path v-for="(d, k) in rosettes[`coupon-${i}`]!.paths" :key="k" :d="d" /></svg>
                              </div>
                              <p class="ap-coupon-by">{{ subsidy.by }}</p>
                              <p class="ap-coupon-amt"><b>{{ subsidy.amount }}</b><span>{{ subsidy.unit }}</span></p>
                              <p class="ap-coupon-who">{{ subsidy.who }}</p>
                            </div>
                            <div class="ap-coupon-stub" aria-hidden="true"><span>補助券</span><small>第<span class="ap-tcy">{{ pad2(i + 1) }}</span>張</small></div>
                          </li>
                        </ul>
                        <table v-if="admission.allowance.length" class="ap-rate">
                          <caption><b>{{ admission.allowanceTitle }}</b><small v-if="admission.allowanceNote">{{ admission.allowanceNote }}</small></caption>
                          <thead><tr><th scope="col">胎次</th><th scope="col">每月</th></tr></thead>
                          <tbody>
                            <tr v-for="(row, i) in admission.allowance" :key="i"><th scope="row">{{ row.order }}</th><td><b>{{ row.amount }}</b> 元</td></tr>
                          </tbody>
                        </table>
                      </template>

                      <template v-else-if="item.slot === 'refunds'">
                        <p v-if="admission.feeIntro">{{ admission.feeIntro }}</p>
                        <div class="ap-faq-clauses">
                          <div v-for="(refund, i) in admission.refunds" :key="i" class="ap-faq-clause">
                            <h4>{{ refund.title }}</h4>
                            <div class="ap-clause-body">
                              <div v-for="(group, k) in refund.groups" :key="k">
                                <h5 v-if="group.label">{{ group.label }}</h5>
                                <ul><li v-for="(line, l) in group.lines" :key="l">{{ line }}</li></ul>
                              </div>
                              <p v-if="refund.note" class="ap-clause-note">{{ refund.note }}</p>
                            </div>
                          </div>
                        </div>
                        <p class="ap-faq-fine">實際金額以學校開的退費單據為準。</p>
                      </template>

                      <ul v-else-if="item.slot === 'phones' && phones.length" class="ap-faq-phones">
                        <li v-for="campus in phones" :key="campus.key">
                          <span>{{ campus.name }}</span>
                          <a :data-campus-key="campus.key" :href="telHref(campus.phone)" :aria-label="`撥打${campus.name}電話 ${campus.phone}`">{{ campus.phone }}</a>
                        </li>
                      </ul>

                      <template v-if="item.link">
                        <a v-if="item.link.href.startsWith('#')" class="ap-faq-link" :href="item.link.href" @click="openFaq(item.link.href.slice(1))">{{ item.link.label }}<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow-right" /></svg></a>
                        <NuxtLink v-else class="ap-faq-link" :to="item.link.href">{{ item.link.label }}<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow-right" /></svg></NuxtLink>
                      </template>
                    </div>
                  </div>
                </details>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </section>
  </main>
</template>

<style src="../assets/css/admission-passport.css"></style>
