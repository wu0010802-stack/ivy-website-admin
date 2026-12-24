import { chapterForHref, type ChapterAnchor } from '~/utils/homeChapters'
import { readMotionViewport } from '~/utils/motionViewport'

/**
 * 首頁有些章節的錨點落在前一道簾幕擦除之前（例如 #life：錨點到了，畫面仍是「關於」）。
 * 章節設了 after（前一道簾幕的 track）時，連到它的站內連結（例如頁尾）與帶著 hash 進站，
 * 都改成先照錨點捲、再補到那道簾幕擦完的位置。其他錨點不經過這裡。
 */
export function scrollPastCurtain(chapter: ChapterAnchor): boolean {
  const target = document.getElementById(chapter.id)
  const track = chapter.after ? document.querySelector<HTMLElement>(chapter.after) : null
  if (!target || !track) return false
  // track 不是 sticky，擦完的位置量得準。視窗高度跟簾幕用同一個基準（2026-12-24）：手機收起網址列後 innerHeight 變高，會停在擦完之前。
  const revealed = () => track.getBoundingClientRect().bottom + window.scrollY - readMotionViewport(track).height
  // 章節包在下一道簾幕的 sticky 裡、簾幕又在動：scrollIntoView 會量到釘住後的位置、捲過頭（#campuses 在 390 寬
  // 會落到標題、分頁、照片都在畫面上方，2026-10-12），直接捲到前一道簾幕擦完的位置。減少動態時沒有簾幕，照錨點捲。
  if (chapter.pinned && track.closest('[data-motion="on"]')) {
    window.scrollTo(0, Math.ceil(revealed()))
    return true
  }
  // 章節區塊在簾幕裡是 sticky，捲動中量到的 top 不可靠，錨點位置交給 scrollIntoView（含 scroll-margin）。
  target.scrollIntoView()
  const end = revealed()
  if (end > window.scrollY) window.scrollTo(0, Math.ceil(end))
  return true
}

function restoredLoad(): boolean {
  const entry = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  return entry?.type === 'reload' || entry?.type === 'back_forward'
}

/** 每幀讀一次 scrollHeight，連續 3 幀不變或滿 1 秒就放行（同 router.options.ts 返回首頁的等法）。 */
function waitForStableHeight(): Promise<void> {
  return new Promise((resolve) => {
    const started = performance.now()
    let last = -1
    let unchanged = 0
    const check = () => {
      const height = document.documentElement.scrollHeight
      unchanged = height === last ? unchanged + 1 : 0
      last = height
      if (unchanged >= 3 || performance.now() - started >= 1000) resolve()
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  })
}

/**
 * 文件載完後再補捲一次（2026-12-24）：WebKit 在整份文件載完前會自己再做一次網址錨點定位，把補捲的結果蓋回簾幕擦除前
 * （環境頁碰過同一件事，見 router.options.ts 的 _waitForEnvironmentLayout）。讀者已經自己動過就不搶。回傳取消函式。
 */
const READER_MOVES = ['wheel', 'touchmove', 'mousedown', 'keydown'] as const
function settleAgainAfterLoad(settle: () => void): () => void {
  let moved = false
  const onMove = () => { moved = true }
  const stop = () => {
    READER_MOVES.forEach(type => window.removeEventListener(type, onMove))
    window.removeEventListener('load', onLoad)
  }
  const onLoad = () => {
    stop()
    if (!moved) settle()
  }
  READER_MOVES.forEach(type => window.addEventListener(type, onMove, { passive: true }))
  window.addEventListener('load', onLoad)
  return stop
}

/**
 * 站內換過頁的歷程 scrollRestoration 是 manual，重新整理時瀏覽器不還原；vue-router 到 pagehide 才存位置，Chrome 重新整理時已經來不及
 * （實測回到頁首）。離開前與分頁切到背景時先記進 history.state，router.options.ts 再還原（2026-12-24）。
 */
function rememberScroll() {
  if (history.scrollRestoration !== 'manual' || !history.state) return
  history.replaceState({ ...history.state, scroll: { left: window.scrollX, top: window.scrollY } }, '')
}
const rememberWhenHidden = () => { if (document.visibilityState === 'hidden') rememberScroll() }

export function useChapterAnchors(chapters: Ref<ChapterAnchor[]>) {
  const router = useRouter()
  function onClick(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!anchor || (anchor as HTMLAnchorElement).target) return
    const chapter = chapterForHref(anchor.getAttribute('href')!, location.origin, chapters.value, location.search)
    if (!chapter) return
    event.preventDefault()
    const hash = `#${chapter.id}`
    if (location.hash === hash) { scrollPastCurtain(chapter); return }
    // 走 router（2026-12-24）：原本自己 pushState，vue-router 不知道多了一筆歷程，按上一頁網址變回 /、畫面留在原地。
    // state.chapterScroll 讓 router.options.ts 不捲到原錨點，位置由這裡捲；上一頁／下一頁由路由還原離開時的位置。
    void router.push({ query: router.currentRoute.value.query, hash, state: { chapterScroll: true } })
      .then(() => { if (!disposed) scrollPastCurtain(chapter) })
  }

  let disposed = false
  let cancelSettle = () => {}
  // 這一頁是整頁載入（hydration）還是站內換頁過來：只能在 setup 當下讀。
  const initialLoad = import.meta.client && useNuxtApp().isHydrating
  onMounted(() => {
    document.addEventListener('click', onClick)
    window.addEventListener('beforeunload', rememberScroll)
    document.addEventListener('visibilitychange', rememberWhenHidden)
    const chapter = chapterForHref(location.href, location.origin, chapters.value)
    if (!chapter) return
    // 重新整理、上一頁／下一頁：交給瀏覽器與路由還原到離開時的位置，不搶回章節（同 router.options.ts 差異 (a)）。
    // 整頁載入看 navigation timing；站內上一頁／下一頁時 vue-router 在 history.state 存了捲動位置。
    if (initialLoad ? restoredLoad() : history.state?.scroll) return
    // 帶 hash 進站、或從別頁連過來（關於頁的校名緞帶）：路由自己的錨點捲動與簾幕量測都在掛載前後，
    // 等版面連續幾幀不變再補（原本只等兩幀，從別頁換過來時會被路由晚到的捲動蓋掉，2026-10-12）。
    const settle = () => { void waitForStableHeight().then(() => { if (!disposed) scrollPastCurtain(chapter) }) }
    settle()
    if (document.readyState !== 'complete') cancelSettle = settleAgainAfterLoad(settle)
  })
  onBeforeUnmount(() => {
    disposed = true
    cancelSettle()
    document.removeEventListener('click', onClick)
    window.removeEventListener('beforeunload', rememberScroll)
    document.removeEventListener('visibilitychange', rememberWhenHidden)
  })
}
