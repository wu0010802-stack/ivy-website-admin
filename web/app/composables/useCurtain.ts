/**
 * 對齊 app.js 的 setupCurtain()：讓 panel 黏住捲動、由下往上被
 * clip-path 擦掉，露出下一個區塊——首頁 Hero 之後每一道接縫都用同一
 * 種切換（belief→day、day→campuses）。CSS 已經在 studio.css 裡
 * （.belief-reveal/.day-reveal 系列規則），這裡只補 JS 端的量測與
 * clip-path 計算。
 *
 * `root`/`track`/`panel` 對應 `<div class="xxx-reveal">` /
 * `<div class="xxx-reveal-track">` / 實際要被擦掉的區塊（例如
 * `.home-belief`），prefix 對應 CSS 自訂屬性名稱（例如 'belief' →
 * `--belief-own`/`--belief-stick`）。
 */
import { readMotionViewport, type MotionViewport } from '../utils/motionViewport'
import { cancelScrollFrame, requestScrollFrame, type ScrollFrameTask } from '../utils/scrollFrame'

type CurtainProgress = ((progress: number | null, screen: number) => void) & { measure?: () => void }
/** 換掉直線 clip-path 的擦除邊（day 簾幕的水彩滲接，composables/useWatercolorSeep.ts）。回傳 true 表示已自行處理這一幀（含 clip-path，useCurtain 不再寫）。 */
export type CurtainEdge = (panel: HTMLElement, progress: number | null, screen: number) => boolean

export function useCurtain(
  rootRef: Ref<HTMLElement | null>,
  trackRef: Ref<HTMLElement | null>,
  panelRef: Ref<HTMLElement | null>,
  prefix: string,
  onProgress?: CurtainProgress,
  edge?: Ref<CurtainEdge | null>
) {
  let disposed = false
  let measureFrame = 0
  let start = 0
  let distance = 1
  let screen = 1
  let lastBody = 0
  let viewport: MotionViewport | undefined
  let lastProgress: number | null | undefined
  let reduceQuery: MediaQueryList | null = null
  let panelObserver: ResizeObserver | null = null
  let bodyObserver: ResizeObserver | null = null
  let focusRoot: HTMLElement | null = null

  const clamp = (n: number) => Math.max(0, Math.min(1, n))

  // 擦完只做記號、不設 inert（2027-01-01）：inert 會把整章從讀屏拿掉，Shift+Tab 也回不去。
  // 焦點進到已經擦掉的內容時由 onFocusIn 捲回看得到的位置；背景影片看這個記號停播（DayExperience）。同值不寫。
  const CLOSED_AT = 0.995
  function setClosed(panel: HTMLElement, closed: boolean) {
    const value = closed ? 'closed' : 'open'
    if (panel.dataset.curtain !== value) panel.dataset.curtain = value
  }

  // 捲動時由共用排程傳入這一幀的 scrollY（utils/scrollFrame.ts）：前一道簾幕剛寫完 clip-path，
  // 這裡再讀 window.scrollY 會逼整頁同步重排。measure 裡直接呼叫時版面剛量過，讀現值即可。
  function update(scrollY = window.scrollY) {
    if (disposed) return
    const root = rootRef.value
    const panel = panelRef.value
    if (!root || !panel) return
    if (root.dataset.motion !== 'on') {
      if (lastProgress === null) return
      lastProgress = null
      panel.style.clipPath = ''
      edge?.value?.(panel, null, screen)
      setClosed(panel, false)
      onProgress?.(null, screen)
      return
    }
    const progress = clamp((scrollY - start) / distance)
    if (progress === lastProgress) return
    lastProgress = progress
    // edge 接手時由它自己寫 clip-path（遮罩底下仍要裁掉，否則被遮掉的地方還會吃到點擊）
    if (!edge?.value?.(panel, progress, screen)) panel.style.clipPath = `inset(0 0 ${(progress * screen).toFixed(1)}px 0)`
    setClosed(panel, progress >= CLOSED_AT)
    onProgress?.(progress, screen)
  }

  const task: ScrollFrameTask = { write: update }
  function schedule() {
    if (!disposed) requestScrollFrame(task)
  }

  function measure() {
    measureFrame = 0
    if (disposed) return
    const root = rootRef.value
    const track = trackRef.value
    const panel = panelRef.value
    if (!root || !track || !panel) return
    viewport = readMotionViewport(root)
    screen = viewport.height
    // sticky 與裁切不影響 panel 自身高度，無須拆掉整道簾幕再量測。
    const own = panel.getBoundingClientRect().height
    root.style.setProperty(`--${prefix}-own`, `${own}px`)
    root.style.setProperty(`--${prefix}-stick`, `${Math.min(0, screen - own)}px`)
    root.dataset.motion = reduceQuery?.matches ? 'still' : 'on'
    const rect = track.getBoundingClientRect()
    start = rect.top + window.scrollY + own - screen
    distance = Math.max(1, rect.height - own)
    lastBody = document.body.offsetHeight
    onProgress?.measure?.()
    lastProgress = undefined
    update()
  }

  // 下層用負邊距疊在 panel 底下，幾何上已經在視窗內，鍵盤 Tab 過去時瀏覽器不會捲動，焦點就藏在還沒擦掉的 panel 後面
  // （2026-12-24，手機的五校第一個分頁）。等瀏覽器自己捲完再看：還被蓋住就捲到這道簾幕擦完的位置。滑鼠、觸控點擊不動。
  // 反過來，焦點（Shift+Tab、讀屏往回讀）進到 panel 裡已經擦掉的部分：捲回還沒開始擦的位置。
  function onFocusIn(event: FocusEvent) {
    const target = event.target
    if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return
    // 瀏覽器自己捲的位置不知道簾幕，可能只露出一半或壓在頁首底下，所以看焦點進來之前有沒有擦掉
    const wiped = (lastProgress ?? 0) > 0
    requestAnimationFrame(() => {
      if (disposed || rootRef.value?.dataset.motion !== 'on' || document.activeElement !== target) return
      const progress = clamp((window.scrollY - start) / distance)
      const panel = panelRef.value
      if (panel && trackRef.value?.contains(target)) {
        const rect = target.getBoundingClientRect()
        const clear = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0
        if (!wiped || (progress < CLOSED_AT && rect.top >= clear && rect.bottom <= (1 - progress) * screen)) return
        // panel 黏住時自己的高度不變：焦點在 panel 裡的位置加上 track 頂端，就是它原本在文件裡的位置
        const own = panel.getBoundingClientRect()
        const top = start + screen - own.height
        window.scrollTo(0, Math.floor(Math.max(top, Math.min(start, top + rect.top - own.top - (screen - rect.height) / 2))))
        return
      }
      if (progress < 1 && target.getBoundingClientRect().top < (1 - progress) * screen) window.scrollTo(0, Math.ceil(start + distance))
    })
  }

  function onResize() {
    if (rootRef.value && readMotionViewport(rootRef.value) !== viewport) scheduleMeasure()
  }

  function scheduleMeasure() {
    if (!disposed && !measureFrame) measureFrame = requestAnimationFrame(measure)
  }

  onMounted(() => {
    reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })
    reduceQuery.addEventListener('change', measure)
    // 擦除邊的遮罩圖非同步產生，好了之後補畫目前這一幀
    if (edge) watch(edge, () => { lastProgress = undefined; schedule() })
    focusRoot = rootRef.value
    focusRoot?.addEventListener('focusin', onFocusIn)
    if (panelRef.value) {
      panelObserver = new ResizeObserver(scheduleMeasure)
      panelObserver.observe(panelRef.value)
    }
    // 上方區塊（例如前一道簾幕）改變高度時，黏住的起點也要跟著重量。
    bodyObserver = new ResizeObserver(() => {
      if (document.body.offsetHeight !== lastBody) scheduleMeasure()
    })
    bodyObserver.observe(document.body)
    document.fonts.ready.then(() => {
      if (!disposed) measure()
    })
    measure()
  })

  onUnmounted(() => {
    disposed = true
    cancelScrollFrame(task)
    cancelAnimationFrame(measureFrame)
    panelObserver?.disconnect()
    bodyObserver?.disconnect()
    focusRoot?.removeEventListener('focusin', onFocusIn)
    window.removeEventListener('scroll', schedule)
    window.removeEventListener('resize', onResize)
    reduceQuery?.removeEventListener('change', measure)
  })
}

/**
 * ?seam=2 接力效果（2026-09-18 定案為預設）：算擦除邊界掃過浮水印
 * 「常春藤」的進度，寫成 `--relay-day` 給 `.relay-day .t-day`（「的一天」）用。
 * 只用在 belief 簾幕的 onProgress。
 *
 * 變數直接寫在 `.t-day` 上、值沒變就不寫：原本寫在 <html>，自訂屬性會繼承，
 * 擦除期間每幀整頁五百多個元素重算樣式（4 倍 CPU 降速的手機模擬每幀約 15ms）。
 * 舊版另寫的 --seam-inset／--relay／--relay-glow 只給原型的 relay-glint 研究面板用，Nuxt 沒有開這個 class。
 */
export function useRelayProgress(panelRef: Ref<HTMLElement | null>) {
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  let wordBottom = 0
  let wordHeight = 0
  let targets: HTMLElement[] = []
  let written = ''
  function write(value: string) {
    if (!targets[0]?.isConnected) {
      targets = Array.from(document.querySelectorAll<HTMLElement>('.t-day'))
      written = ''
    }
    if (value === written) return
    written = value
    for (const target of targets) target.style.setProperty('--relay-day', value)
  }
  function measure() {
    const word = panelRef.value?.querySelector<HTMLElement>('.wm-b')
    const backdrop = panelRef.value?.querySelector<HTMLElement>('.belief-backdrop')
    if (!word || !backdrop) return
    const wordRect = word.getBoundingClientRect()
    const backdropRect = backdrop.getBoundingClientRect()
    // 簾幕擦除期間，backdrop 固定在自己的 sticky top。只量相對位置，
    // 避免每一幀先寫 clip-path，再讀 rect 強迫瀏覽器同步重排。
    wordHeight = wordRect.height
    wordBottom = wordRect.bottom - backdropRect.top + (Number.parseFloat(getComputedStyle(backdrop).top) || 0)
  }
  const update = (progress: number | null, screen: number) => {
    if (progress === null) {
      write('1')
      return
    }
    const seamY = screen - progress * screen
    const t = progress <= 0 ? 0 : progress >= 1 ? 1 : wordHeight ? clamp((wordBottom - seamY) / wordHeight) : 0
    write(clamp((t - 0.7) / 0.3).toFixed(3))
  }
  return Object.assign(update, { measure })
}
