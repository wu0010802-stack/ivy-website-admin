import { onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'

// 捲到之後頁高還會變（上面的提示、各區資料晚一點才到）：跟著重新對位，這麼久沒再變才算停好。
const SETTLED_MS = 600
const LIMIT_MS = 4000
const TAKEN_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/** 看完一筆按返回、或重新整理，清單回到剛才的位置（2026-12-22）。清單要等資料回來才有高度，所以跟著頁面長高一路對位；
 *  停好了、等太久、或使用者自己先動了就放手，不搶他的捲動。 */
export function useReturnScroll() {
  const router = useRouter()
  let stop = () => {}

  /** 離開時的位置：vue-router 記在瀏覽歷程裡，上一頁、下一頁、重新整理才有；點連結進來的是 0。
   *  網址指到頁面裡某一條的（使用小技巧 #tip-…）由那一頁自己捲過去，也是 0。 */
  function savedTop(): number {
    if (router.currentRoute.value.hash.startsWith('#tip-')) return 0
    return (router.options.history.state as { scroll?: { top?: number } | null }).scroll?.top ?? 0
  }

  function restore(top: number) {
    stop()
    let settled = 0
    const align = () => {
      const furthest = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      window.scrollTo(0, Math.min(top, furthest))
      window.clearTimeout(settled)
      if (furthest >= top) settled = window.setTimeout(() => stop(), SETTLED_MS)
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(align)
    const limit = window.setTimeout(() => stop(), LIMIT_MS)
    const takeOver = () => stop()
    stop = () => {
      stop = () => {}
      observer?.disconnect()
      window.clearTimeout(settled)
      window.clearTimeout(limit)
      TAKEN_OVER.forEach((type) => window.removeEventListener(type, takeOver))
    }
    TAKEN_OVER.forEach((type) => window.addEventListener(type, takeOver, { passive: true }))
    observer?.observe(document.body)
    align()
  }

  onBeforeUnmount(() => stop())
  return { savedTop, restore, cancel: () => stop() }
}
