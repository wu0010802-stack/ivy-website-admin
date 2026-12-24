<script setup lang="ts">
import { pickImage } from '~/utils/media-image'
import { dayPrintSizes } from '~/utils/responsive-image'
import { pageTitleLines } from '~/utils/page-content'
import type { DayMoment } from '~/types/site-content'
import type { PaperHandle } from '~/utils/paperPrints'
import { mayAutoplay, type ConnectionInfo } from '~/utils/media-policy'
import { isScrollIdle, scheduleScrollIdle } from '~/utils/scrollIdle'
import { warmPaper, warmPaperWhenIdle } from '~/utils/paper-warm'
import { REMOUNT_AFTER_LOSS_MS, registerMountedPaper, unregisterMountedPaper, type MountedPaper } from '~/utils/paper-budget'
import { FLIP_MS, turnTarget } from '~/utils/printFlip'
import { CORNER_REST, PUFF_MS, leadPose, puffPose, strongest, type CornerPose } from '~/utils/cornerWind'
import { curlAngle } from '~/utils/cornerCurl'
import { OPENER_DELAY_MS, markOpenerShown, onScreen, openerShown, seenEnough, startsFaceDown, tapDuringOpen } from '~/utils/printOpener'

const props = defineProps<{ moment: DayMoment; index: number; active?: boolean }>()

// 照片的 sizes 依原圖比例算（相框是正方形，橫幅照片要畫得比框寬，見 dayPrintSizes）。沒有 srcset 時 pickImage 不給 sizes，照舊不輸出。
const photoAttrs = computed(() => {
  const attrs = pickImage(props.moment.photo, props.moment.photoMedia)
  return attrs.sizes ? { ...attrs, sizes: dayPrintSizes(attrs.width, attrs.height) } : attrs
})

const isFlipped = ref(false)
// CSS 3D 版的翻面位置（半圈為單位，負值＝右緣掀起往左翻）；WebGL 版自己算連續位置。
const turn = ref(0)
const isTurning = ref(false)
const isRevealed = ref(false)
const isTilting = ref(false)
const isSnapping = ref(false)
const webglReady = ref(false)
const isCornering = ref(false)
const cardEl = ref<HTMLLIElement | null>(null)
const wrapEl = ref<HTMLDivElement | null>(null)
const printEl = ref<HTMLDivElement | null>(null)
const frontCornerEl = ref<HTMLSpanElement | null>(null)
const backCornerEl = ref<HTMLSpanElement | null>(null)
let observer: IntersectionObserver | null = null
let nearObserver: IntersectionObserver | null = null
let paper: PaperHandle | null = null
let paperPending = false
let tiltFrame = 0
let pointerPosition: { x: number; y: number } | null = null
let cueTimer = 0
let cornerFrame = 0
let deferPaper = false
let isNear = false
let cancelPaper: (() => void) | null = null
let lastFlipAt = Number.NEGATIVE_INFINITY
let reduceQuery: MediaQueryList | null = null
// 觸控裝置的掛載名額（paper-budget.ts）：超額時離視窗最遠的卡會被 detachPaper 卸回 CSS 版。
let mountedEntry: MountedPaper | null = null
function detachPaper() {
  if (mountedEntry) unregisterMountedPaper(mountedEntry)
  mountedEntry = null
  paper?.dispose()
  paper = null
  webglReady.value = false
}
// 共用的 WebGL context 遺失（手機切到背景、記憶體吃緊；paperPrints.ts 的 handleContextLost，2026-11-11）：
// 這張紙不能再畫了，馬上卸回 CSS 版——DOM 的內容永遠是對的，原本會留著別張卡的畫面或整張不見。
// 過一會兒照平常的路重掛（手機等捲動停下、要在畫面附近）；同一頁再遺失一次 paperPrints 就停用 WebGL，卡片維持 CSS 版。
let remountTimer = 0
function returnToCss() {
  // .print 從 transform:none 回到 rotateY(var(--flip))：已翻到背面的卡不要在讀者眼前再翻一次
  isSnapping.value = true
  detachPaper()
  requestAnimationFrame(() => requestAnimationFrame(() => {
    isSnapping.value = false
  }))
  // 翻面起手、進場輕掀若還在跑，改由 CSS 版的紙角接手
  renderCorner()
}
function onPaperLost() {
  returnToCss()
  window.clearTimeout(remountTimer)
  remountTimer = window.setTimeout(() => {
    remountTimer = 0
    if (!wrapEl.value?.isConnected || paper) return
    if (deferPaper) queuePaper()
    else if (isNear) void attachPaper()
  }, REMOUNT_AFTER_LOSS_MS)
}
// 頁面開著時才打開「減少動態」：馬上退回 CSS 版（那裡的動態由 CSS 關掉），跑到一半的紙角也收平（2026-12-24）。
// 之後 mountPaper 自己會擋（canUseWebGL 看減少動態），不必另外停觀測。
function onReduceMotionChange() {
  if (!reduceQuery?.matches) return
  window.clearTimeout(cueTimer)
  cueTimer = 0
  leadAt = puffAt = 0
  isRevealed.value = true
  if (paper) returnToCss()
  else renderCorner()
}
let turnFrom = 0
let turningTimer = 0
let openerObserver: IntersectionObserver | null = null
let openerTimer = 0
// F 第一張翻開進場（utils/printOpener.ts）：背面朝上等讀者，翻開前不顯影、不做進場輕掀
let openerPending = false
let openedAt = Number.NEGATIVE_INFINITY
// 翻面後這段時間暫停游標傾斜與 WebGL 初始化（WebGL 版另有約 0.2 秒紙張回彈）
const FLIP_SETTLE_MS = FLIP_MS + 150

// 翻面暗示 A 角落捲起（utils/cornerWind.ts）：沒有折角，觀者看到的右下角被掀起。兩個來源取大的那個：
// 點下去時翻面起手（角先捲，翻面本身不變）、顯影完成後輕掀一次。捲動時不動（2026-10-03 拿掉捲動起風）。
// WebGL 版把角度餵給 paperPrints.ts 彎網格；CSS 版用兩片 3D 三角紙近似（styles.css 的 .print-corner）。
// 首張偷看已由 F 第一張翻開進場取代（見下方 faceDownQuietly／runOpener）。
let leadAt = 0
let puffAt = 0
// 翻面起手捲的是點下去那一刻朝向觀者的那一面
let leadSide: 'front' | 'back' = 'front'

function cornerNow(now: number): { pose: CornerPose; side: 'front' | 'back' } {
  const flying = now - lastFlipAt < FLIP_MS
  let pose: CornerPose = CORNER_REST
  if (leadAt) pose = strongest(pose, leadPose(now - leadAt))
  if (puffAt) pose = strongest(pose, puffPose(now - puffAt))
  return { pose, side: flying ? leadSide : isFlipped.value ? 'back' : 'front' }
}

// CSS 版受光：光從左上前方來，角落往觀者掀起時先迎光、過 90° 換另一面
const LIGHT = [-0.35, -0.45, 1]
const LIGHT_LEN = Math.hypot(LIGHT[0]!, LIGHT[1]!, LIGHT[2]!)
function faceShade(angle: number): [number, number] {
  const tilt = Math.sin(angle) / Math.SQRT2
  const lit = (-tilt * LIGHT[0]! - tilt * LIGHT[1]! + Math.cos(angle) * LIGHT[2]!) / LIGHT_LEN
  const rest = LIGHT[2]! / LIGHT_LEN
  const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
  return [clamp01(1 - lit / rest) * 0.45, clamp01(1 + lit / rest) * 0.45]
}

const CORNER_VARS = ['--corner-a', '--corner-t', '--corner-lift', '--corner-shade-a', '--corner-shade-b', '--corner-tip-shade-a', '--corner-tip-shade-b']

function writeCssCorner(pose: CornerPose, side: 'front' | 'back') {
  const on = pose.hinge > 0.002
  // 已經收平就不再每幀清變數（輕掀收尾那幾格）
  if (!on && !isCornering.value) return
  if (isCornering.value !== on) isCornering.value = on
  const active = side === 'front' ? frontCornerEl.value : backCornerEl.value
  const idle = side === 'front' ? backCornerEl.value : frontCornerEl.value
  for (const name of CORNER_VARS) idle?.style.removeProperty(name)
  if (!active) return
  if (!on) {
    for (const name of CORNER_VARS) active.style.removeProperty(name)
    return
  }
  // 兩片三角紙近似同一條彎曲：靠折線那片取 u=0.25 的角度，角尖那片再多轉到 u=0.75
  const base = curlAngle(pose.hinge, pose.tip, 0.25)
  const tip = curlAngle(pose.hinge, pose.tip, 0.75)
  const [a, b] = faceShade(base)
  const [ta, tb] = faceShade(tip)
  const style = active.style
  style.setProperty('--corner-a', `${((base * 180) / Math.PI).toFixed(2)}deg`)
  style.setProperty('--corner-t', `${(((tip - base) * 180) / Math.PI).toFixed(2)}deg`)
  style.setProperty('--corner-lift', Math.sin(Math.min(tip, Math.PI / 2)).toFixed(3))
  style.setProperty('--corner-shade-a', a.toFixed(3))
  style.setProperty('--corner-shade-b', b.toFixed(3))
  style.setProperty('--corner-tip-shade-a', ta.toFixed(3))
  style.setProperty('--corner-tip-shade-b', tb.toFixed(3))
}

function renderCorner(now = performance.now()) {
  const { pose, side } = cornerNow(now)
  if (paper) paper.setCorner(pose)
  else writeCssCorner(pose, side)
}

// 翻面起手與進場輕掀的時鐘：跑完就收掉
function runCorner() {
  if (cornerFrame) return
  const step = (now: number) => {
    cornerFrame = 0
    if (!wrapEl.value?.isConnected) return
    if (leadAt && now - leadAt >= FLIP_MS) leadAt = 0
    if (puffAt && now - puffAt >= PUFF_MS) puffAt = 0
    renderCorner(now)
    if (leadAt || puffAt) cornerFrame = requestAnimationFrame(step)
  }
  cornerFrame = requestAnimationFrame(step)
}

// F：載入後才翻成背面（SSR 與無 JS 維持正面朝上）。這時卡片在畫面外，直接跳過去、不播翻面。
function faceDownQuietly() {
  openerPending = true
  isSnapping.value = true
  isFlipped.value = true
  turn.value = -1
  requestAnimationFrame(() => requestAnimationFrame(() => {
    isSnapping.value = false
  }))
}

function openerInView(): boolean {
  const box = cardEl.value?.getBoundingClientRect()
  return Boolean(box && seenEnough(box.top, box.bottom, window.innerHeight))
}

// 示範結束（自己翻開、讀者先點，或減少動態下看過）：記下這個工作階段，收掉觀測
function settleOpener() {
  openerPending = false
  markOpenerShown()
  window.clearTimeout(openerTimer)
  openerTimer = 0
  openerObserver?.disconnect()
  openerObserver = null
}

// 讀者看得夠多、停留 0.8 秒：自己翻成照片，照片接著顯影（進場輕掀不做，翻開本身就是示範）
function runOpener() {
  openerTimer = 0
  if (!openerPending || !wrapEl.value?.isConnected || !openerInView()) return
  settleOpener()
  // 等待的 0.8 秒裡打開了減少動態：不翻，停在背面等讀者點（同一開始就減少動態）
  if (reduceQuery?.matches) return
  observer?.disconnect()
  isRevealed.value = true
  openedAt = performance.now()
  turnPrint()
}

function watchOpener(reduce: boolean) {
  if (!cardEl.value) return
  openerObserver = new IntersectionObserver(
    (entries) => {
      window.clearTimeout(openerTimer)
      openerTimer = 0
      if (!entries.at(-1)?.isIntersecting || !openerInView()) return
      // 減少動態：不翻，停在背面等讀者點；看過就算示範過，下次載入正面朝上
      if (reduce) settleOpener()
      else openerTimer = window.setTimeout(runOpener, OPENER_DELAY_MS)
    },
    // 「看得夠多」要比對卡片與視窗較矮者，交給 seenEnough 判斷；門檻切細才不會漏掉那一刻
    { threshold: Array.from({ length: 21 }, (_, i) => i / 20) }
  )
  openerObserver.observe(cardEl.value)
}

function scheduleCues() {
  const mobile = window.matchMedia('(max-width: 760px)').matches
  // 顯影：桌機 3.2 秒、手機 0.9 秒（paperPrints.ts／styles.css 同參數），完成後角落輕掀一次
  const delay = mobile ? 1100 : 3400
  cueTimer = window.setTimeout(() => {
    cueTimer = 0
    if (isFlipped.value || reduceQuery?.matches) return
    puffAt = performance.now()
    runCorner()
  }, delay)
}

function applyTilt() {
  tiltFrame = 0
  const wrap = wrapEl.value
  const card = printEl.value
  if (!wrap || !card || !pointerPosition) return
  const box = wrap.getBoundingClientRect()
  const x = (pointerPosition.x - box.left) / box.width
  const y = (pointerPosition.y - box.top) / box.height
  card.style.setProperty('--ry', `${((x - 0.5) * 14).toFixed(2)}deg`)
  card.style.setProperty('--rx', `${((0.5 - y) * 10).toFixed(2)}deg`)
  card.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`)
  card.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`)
  card.style.setProperty('--glare', '1')
}

function onPointerMove(event: PointerEvent) {
  if (performance.now() - lastFlipAt < FLIP_SETTLE_MS) return
  if (paper) {
    paper.pointerMove(event.clientX, event.clientY)
    return
  }
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!fine || reduce) return
  pointerPosition = { x: event.clientX, y: event.clientY }
  isTilting.value = true
  if (!tiltFrame) tiltFrame = requestAnimationFrame(applyTilt)
}

function onPointerLeave() {
  if (paper) {
    paper.pointerLeave()
    return
  }
  pointerPosition = null
  cancelAnimationFrame(tiltFrame)
  tiltFrame = 0
  isTilting.value = false
  const card = printEl.value
  if (card) {
    card.style.removeProperty('--rx')
    card.style.removeProperty('--ry')
    card.style.removeProperty('--glare')
  }
}

// WebGL 紙張版（比稿 R）：快接近視窗才載 three，成功就把 DOM 卡片的
// 翻面／傾斜／顯影交給它；失敗或減少動態就維持 CSS 3D 版。
function readyForPaper() {
  return !deferPaper || (isNear && isScrollIdle() && !cueTimer && !cornerFrame && performance.now() - lastFlipAt >= FLIP_SETTLE_MS)
}

function queuePaper() {
  if (!isNear || !wrapEl.value?.isConnected || paper || cancelPaper) return
  cancelPaper = scheduleScrollIdle(async () => {
    cancelPaper = null
    await attachPaper()
  })
}

async function attachPaper() {
  if (paper || paperPending || !wrapEl.value) return
  if (!readyForPaper()) { queuePaper(); return }
  paperPending = true
  const module = await import('~/utils/paperPrints').catch(() => null)
  if (!module || !wrapEl.value?.isConnected) { paperPending = false; return }
  const { mountPaper } = module
  const handle = await mountPaper(wrapEl.value, {
    kicker: kicker.value,
    titleLines: titleLines.value,
    time: props.moment.time,
    story: props.moment.story,
    question: props.moment.question,
    answer: props.moment.answer
  }, {
    // CSS 版已經開始顯影就從它目前的深淺接著顯影，不重播（桌機原本從空白再顯影一次，2026-12-24）；
    // 手機停下才接手，那時早就顯影完，拿到的就是完成的正反面。
    get developed() { return isRevealed.value },
    get flipped() { return isFlipped.value },
    // 停留段落的時間戳亮一階：建場時就照目前狀態畫，下面的 setActive 狀態相同就不再整張重畫重傳
    get active() { return Boolean(props.active) },
    canMount: readyForPaper,
    onLost: onPaperLost
  })
  paperPending = false
  if (!handle) {
    if (!readyForPaper()) queuePaper()
    return
  }
  // 建場等待期間離頁，或剛打開減少動態：不接手
  if (!wrapEl.value?.isConnected || reduceQuery?.matches) {
    handle.dispose()
    return
  }
  // 先收掉 CSS 版的游標傾斜，再把 paper 指定好：反過來會走進 paper 分支呼叫 rest()，
  // 對剛建好、本來就沒有傾斜的紙多排一幀一模一樣的畫面，CSS 的傾斜變數反而沒清（2026-11-05）。
  onPointerLeave()
  paper = handle
  // 觸控裝置保留 nearObserver：被名額擠掉（detachPaper）後捲回來還要能重排。
  if (!deferPaper) {
    nearObserver?.disconnect()
    nearObserver = null
  }
  webglReady.value = true
  isCornering.value = false
  renderCorner()
  paper.setFlipped(isFlipped.value)
  paper.setActive(Boolean(props.active))
  if (isRevealed.value) paper.setRevealed()
  if (deferPaper) {
    mountedEntry = {
      near: () => isNear,
      distance: () => {
        const rect = cardEl.value?.getBoundingClientRect()
        return rect ? Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2) : Number.POSITIVE_INFINITY
      },
      detach: detachPaper
    }
    registerMountedPaper(mountedEntry)
  }
}

watch(isFlipped, (value) => paper?.setFlipped(value))
watch(isRevealed, (value) => {
  if (value) paper?.setRevealed()
})
watch(
  () => props.active,
  (value) => paper?.setActive(Boolean(value))
)

onMounted(() => {
  reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  const prefersReducedMotion = reduceQuery.matches
  reduceQuery.addEventListener('change', onReduceMotionChange)
  deferPaper = window.matchMedia('(hover: none) and (pointer: coarse)').matches
  const box = cardEl.value?.getBoundingClientRect()
  if (box && typeof IntersectionObserver !== 'undefined' && startsFaceDown(props.index, openerShown(), onScreen(box.top, box.bottom, window.innerHeight))) {
    faceDownQuietly()
    watchOpener(prefersReducedMotion)
  }
  if (prefersReducedMotion || typeof IntersectionObserver === 'undefined' || !cardEl.value) {
    isRevealed.value = true
    return
  }
  const connection = (navigator as Navigator & { connection?: ConnectionInfo }).connection
  const motionAllowed = mayAutoplay(prefersReducedMotion, connection)
  // three 不進首屏 prefetch：整頁載完閒置時暖載，卡片先接近就提早（見 utils/paper-warm.ts）
  if (motionAllowed) warmPaperWhenIdle()
  if (motionAllowed) nearObserver = new IntersectionObserver(
    (entries) => {
      isNear = entries.at(-1)?.isIntersecting ?? false
      if (isNear) warmPaper()
      if (!isNear) {
        cancelPaper?.()
        cancelPaper = null
      } else if (deferPaper) {
        // 原生捲動優先；逐張在停止滑動後初始化，離開附近範圍就取消。
        queuePaper()
      } else {
        nearObserver?.disconnect()
        nearObserver = null
        void attachPaper()
      }
    },
    // 手機只初始化真的進入畫面的卡片，避免停在下一區塊仍替離屏照片建場。
    { rootMargin: deferPaper ? '0px' : '60% 0px' }
  )
  nearObserver?.observe(cardEl.value)
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        // F 第一張翻開前不顯影，由 runOpener 接手
        if (entry.isIntersecting && !openerPending) {
          isRevealed.value = true
          observer?.disconnect()
          scheduleCues()
        }
      }
    },
    { rootMargin: '0px 0px -10% 0px', threshold: 0.2 }
  )
  observer.observe(cardEl.value)
})

onUnmounted(() => {
  reduceQuery?.removeEventListener('change', onReduceMotionChange)
  observer?.disconnect()
  observer = null
  nearObserver?.disconnect()
  nearObserver = null
  openerObserver?.disconnect()
  openerObserver = null
  cancelPaper?.()
  cancelPaper = null
  cancelAnimationFrame(tiltFrame)
  cancelAnimationFrame(cornerFrame)
  window.clearTimeout(cueTimer)
  window.clearTimeout(openerTimer)
  window.clearTimeout(turningTimer)
  window.clearTimeout(remountTimer)
  detachPaper()
})

function toggleFlip(event: MouseEvent) {
  // 滑鼠／觸控點完就放掉焦點：否則之後按方向鍵或空白鍵捲頁，Chrome 會把這顆按鈕判成
  // :focus-visible，冒出不跟紙傾斜的平面綠框，空白鍵還會再翻一次。鍵盤 Enter／Space 的 click detail 為 0，保留焦點框。
  if (event.detail > 0) (event.currentTarget as HTMLButtonElement | null)?.blur()
  // F 自己翻開的途中被點：讓它翻完，不要原路翻回背面
  if (tapDuringOpen(performance.now() - openedAt)) return
  // 讀者比 F 的自動翻開先點：示範就算完成，照片跟著翻過來開始顯影
  if (openerPending) {
    settleOpener()
    observer?.disconnect()
    isRevealed.value = true
  }
  turnPrint()
}

// 翻面本身：讀者點擊與 F 的自動翻開共用（自動翻開不放焦點、不算讀者翻過）
function turnPrint() {
  // 翻面接管提示動畫：進場輕掀不在翻頁途中繼續拉動紙張。
  window.clearTimeout(cueTimer)
  cueTimer = 0
  puffAt = 0
  onPointerLeave()
  const now = performance.now()
  // 靜止時往左翻一格；翻到一半再點就原路翻回（CSS 版讀不到連續角度，用「是否仍在翻」判斷）
  const inFlight = now - lastFlipAt < FLIP_MS
  if (!inFlight) {
    turnFrom = turn.value
    // 翻面起手：觀者看到的右下角先捲起；翻到一半再點是原路翻回，不再起手
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      leadAt = now
      leadSide = isFlipped.value ? 'back' : 'front'
      runCorner()
    }
  }
  lastFlipAt = now
  isFlipped.value = !isFlipped.value
  turn.value = turnTarget(inFlight ? (turn.value + turnFrom) / 2 : turn.value, isFlipped.value)
  liftCssPrint(inFlight)
  // 紙在動時先藏起鍵盤焦點框：它是平的矩形，不跟著紙翻轉與抬升
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    isTurning.value = true
    window.clearTimeout(turningTimer)
    turningTimer = window.setTimeout(() => {
      isTurning.value = false
    }, FLIP_MS + 100)
  }
}

// CSS 3D 版沒有 z 軸抬升：翻面時整張微微放大再放下，立起那一刻最高（約 1/3 時間，與 WebGL 版同節奏）。
function liftCssPrint(inFlight: boolean) {
  const wrap = wrapEl.value
  if (paper || !wrap || typeof wrap.animate !== 'function') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const current = getComputedStyle(wrap).scale
  const from = current && current !== 'none' ? current : '1'
  wrap.getAnimations().forEach((animation) => animation.cancel())
  wrap.animate(
    [{ scale: from }, { scale: '1.035', offset: inFlight ? 0.2 : 0.34 }, { scale: '1' }],
    { duration: inFlight ? FLIP_MS * 0.6 : FLIP_MS, easing: 'ease-in-out' }
  )
}

const kicker = computed(() => `${String(props.index + 1).padStart(2, '0')} / ${props.moment.label}`)
// 標題大字不放逗號、句號（WebGL 畫布也讀這份）
const titleLines = computed(() => pageTitleLines(props.moment.title))
</script>

<template>
  <li
    ref="cardEl"
    class="day-print"
    :class="[`tint-${moment.tint}`, { 'is-revealed': isRevealed, 'is-active': active }]"
    :id="`day-${moment.key}`"
  >
    <div class="print-card">
      <div
        ref="wrapEl"
        class="print-wrap"
        :class="{ 'is-flipped': isFlipped, 'is-turning': isTurning, 'is-tilting': isTilting, 'is-snapping': isSnapping, 'is-cornering': isCornering, 'webgl-ready': webglReady }"
        :style="{ '--flip': `${turn * 180}deg` }"
        @pointermove="onPointerMove"
        @pointerleave="onPointerLeave"
      >
        <div ref="printEl" class="print">
          <!-- 紙膠帶黏在相紙上，跟著紙一起翻；背面只露出超出紙緣的那一截 -->
          <span class="print-tape" aria-hidden="true" />
          <div class="print-face print-front" :inert="isFlipped">
            <!-- 後台新增、還沒有照片的卡片：同尺寸的空白相紙（色調跟著卡片），不放破圖。 -->
            <figure class="print-figure" :class="{ 'is-blank': !moment.photo && !moment.photoMedia }">
              <ResponsivePicture
                v-if="moment.photo || moment.photoMedia" class="print-photo"
                v-bind="photoAttrs"
                :style="moment.photoMedia?.position ? { objectPosition: moment.photoMedia.position } : undefined"
                :alt="moment.alt" loading="lazy" fetchpriority="low" decoding="async"
              />
              <time class="print-stamp" :datetime="moment.time">{{ moment.time }}</time>
            </figure>
            <div class="print-foot">
              <p class="print-kicker">{{ kicker }}</p>
              <h3><template v-for="(line, i) in titleLines" :key="i">{{ line }}<br v-if="i < titleLines.length - 1"></template></h3>
            </div>
          </div>
          <div class="print-face print-back" :id="`day-story-${moment.key}`" :inert="!isFlipped">
            <p class="print-kicker">{{ kicker }}</p>
            <p class="print-story">{{ moment.story }}</p>
            <div class="print-ask">
              <p class="print-question">{{ moment.question }}</p>
              <p class="print-answer">{{ moment.answer }}</p>
            </div>
          </div>
          <!-- A 角落捲起的 CSS 版：正反面各一片，貼在各自朝向觀者時的右下角；翻面起手或進場輕掀時才切開紙角換上它（.is-cornering）。WebGL 版不用。 -->
          <span ref="frontCornerEl" class="print-corner is-front" aria-hidden="true">
            <span class="print-corner-shadow" />
            <span class="print-corner-flap"><i class="print-corner-a" /><i class="print-corner-b" /><span class="print-corner-tip"><i class="print-corner-a" /><i class="print-corner-b" /></span></span>
          </span>
          <span ref="backCornerEl" class="print-corner is-back" aria-hidden="true">
            <span class="print-corner-shadow" />
            <span class="print-corner-flap"><i class="print-corner-a" /><i class="print-corner-b" /><span class="print-corner-tip"><i class="print-corner-a" /><i class="print-corner-b" /></span></span>
          </span>
        </div>
        <button
          class="print-turn"
          type="button"
          :data-track-action="`polaroid_${moment.key}`"
          :aria-label="`${moment.label}：${isFlipped ? '再點一下，回到照片' : '點照片，看看背面'}`"
          :aria-expanded="isFlipped"
          :aria-controls="`day-story-${moment.key}`"
          @click="toggleFlip"
        />
      </div>
    </div>
  </li>
</template>
