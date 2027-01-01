/**
 * 對齊 app.js 的 setupHomeReveal()：首屏 Hero 捲動時整段黏住並淡出，
 * 讓「關於常春藤」簾幕接手。優先用原生 CSS `animation-timeline: view()`
 * （新瀏覽器，CSS 已在 studio.css 的 `.home-reveal[data-motion="native"]`
 * 系列規則），不支援時退回這裡手算 clip-path/opacity/transform 插值。
 *
 * `refs` 需要 root(.home-reveal)/track(.home-reveal-track)/
 * hero(.studio-hero)/copy(.studio-hero-copy)/image(.studio-hero-image)/
 * media(.studio-media)/actions(.studio-actions)。
 */
import { readMotionViewport, type MotionViewport } from '../utils/motionViewport'
import { cancelScrollFrame, requestScrollFrame, type ScrollFrameTask } from '../utils/scrollFrame'

export interface HomeRevealRefs {
  root: Ref<HTMLElement | null>
  track: Ref<HTMLElement | null>
  hero: Ref<HTMLElement | null>
  copy: Ref<HTMLElement | null>
  image: Ref<HTMLElement | null>
  media: Ref<HTMLElement | null>
  actions: Ref<HTMLElement | null>
}

export function useHomeReveal(refs: HomeRevealRefs) {
  let disposed = false
  let measureFrame = 0
  let start = 0
  let distance = 1
  let copyRise = 0
  let reduceQuery: MediaQueryList | null = null
  let mobileQuery: MediaQueryList | null = null
  let copyObserver: ResizeObserver | null = null
  let native = false
  let viewport: MotionViewport | undefined
  let lastProgress = Number.NaN

  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  // 同值不重寫（同 useCurtain）：揭幕段過了門檻之後每幀都是 true 再設成 true，
  // Chromium 每次仍會改屬性、做一次樣式重算。
  const setInert = (el: HTMLElement, value: boolean) => {
    if (el.inert !== value) el.inert = value
  }

  // scrollY 由共用排程傳入（同 useCurtain，utils/scrollFrame.ts）；measure 裡直接呼叫時讀現值。
  function update(scrollY = window.scrollY) {
    if (disposed) return
    const { root, hero, copy, image, media, actions } = refs
    if (!root.value || !hero.value || !copy.value || !image.value || !media.value || !actions.value) return

    const animated = root.value.dataset.motion !== 'still'
    const progress = animated ? clamp((scrollY - start) / distance) : 0
    if (progress === lastProgress) return
    lastProgress = progress
    root.value.classList.toggle('is-revealing', animated && progress > 0.08)
    // 首屏自己不設 inert（2027-01-01）：捲走後標題仍要讓讀屏往回讀得到；看不見的播放鈕在下面兩行照舊不能 Tab。
    setInert(actions.value, animated && progress >= 0.15)
    setInert(media.value, animated && progress >= 0.2)

    if (root.value.dataset.motion === 'fallback') {
      const mobile = mobileQuery?.matches ?? false
      const fade = clamp(progress / 0.48)
      hero.value.style.clipPath = `inset(0 0 ${clamp((progress - 0.1) / 0.9) * 100}% 0)`
      hero.value.style.setProperty('--reveal-film-opacity', String(1 - fade))
      image.value.style.opacity = String(1 - fade)
      copy.value.style.opacity = String(1 - (mobile ? 0.72 : 0.75) * fade)
      copy.value.style.transform = `translateY(${-copyRise * fade}px) scale(${1 - (mobile ? 0.04 : 0.1) * fade})`
      copy.value.style.color = mobile ? 'var(--text)' : `rgb(${255 - 223 * fade} ${253 - 190 * fade} ${245 - 195 * fade})`
      media.value.style.opacity = String(1 - clamp(progress / 0.2))
    }
  }

  const task: ScrollFrameTask = { write: update }
  function schedule() {
    if (!disposed) requestScrollFrame(task)
  }

  function measure() {
    measureFrame = 0
    if (disposed) return
    const { root, track, hero, copy, image, media } = refs
    if (!root.value || !track.value || !hero.value || !copy.value || !image.value || !media.value) return

    root.value.dataset.motion = 'still'
    ;[hero.value, copy.value, image.value, media.value].forEach((el) => el.removeAttribute('style'))
    viewport = readMotionViewport(root.value)
    const height = viewport.height
    const mobile = mobileQuery?.matches ?? false
    copyRise = mobile ? height * 0.2 : 0
    // 只有內容真的超出可視高度才需要退回 fallback。
    const fits = hero.value.getBoundingClientRect().height <= height + 1
    // 與 performance.css 的首屏預留條件一致。手機加高影片後自然捲動，
    // 讓影片下方的完整文案與按鈕都能讀到，不在閱讀中啟動揭幕淡出。
    root.value.dataset.motion = reduceQuery?.matches || !fits || mobile ? 'still' : native ? 'native' : 'fallback'
    const rect = track.value.getBoundingClientRect()
    start = rect.top + window.scrollY
    distance = Math.max(1, rect.height - height)
    lastProgress = Number.NaN
    update()
  }

  function onResize() {
    if (refs.root.value && readMotionViewport(refs.root.value) !== viewport) scheduleMeasure()
  }

  function scheduleMeasure() {
    if (!disposed && !measureFrame) measureFrame = requestAnimationFrame(measure)
  }

  onMounted(() => {
    reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    mobileQuery = window.matchMedia('(max-width: 1000px)')
    native =
      typeof CSS !== 'undefined' &&
      CSS.supports('animation-timeline: view()') &&
      CSS.supports('animation-range: contain 0% contain 100%')

    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })
    reduceQuery.addEventListener('change', measure)
    mobileQuery.addEventListener('change', measure)
    if (refs.copy.value) {
      copyObserver = new ResizeObserver(scheduleMeasure)
      copyObserver.observe(refs.copy.value)
    }
    document.fonts.ready.then(() => {
      if (!disposed) measure()
    })
    measure()
  })

  onUnmounted(() => {
    disposed = true
    cancelScrollFrame(task)
    cancelAnimationFrame(measureFrame)
    copyObserver?.disconnect()
    window.removeEventListener('scroll', schedule)
    window.removeEventListener('resize', onResize)
    reduceQuery?.removeEventListener('change', measure)
    mobileQuery?.removeEventListener('change', measure)
  })
}
