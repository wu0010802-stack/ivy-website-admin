import { onBeforeUnmount } from 'vue'
import { SECTION_GAP, focusHeading, isLoading, panelOf, sectionHeading } from '../components/analytics/sections'

const LIMIT_MS = 10_000
const SETTLED_MS = 500
const TAKEN_OVER = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/**
 * 從別的分類（或貼給同事的網址）直接到某一張表（2026-12-23）：那張表可能還在讀、上面的表也還會長高，
 * 所以等標題出現就先停過去，之後跟著頁面長高一路對位，都讀好、不再變動才放手。
 * 使用者自己先捲或先按就不搶。到了把焦點放在標題上，並讓那張表亮一下，看得出是哪一張。
 */
export function useSectionArrival(line: () => number) {
  let stop = () => {}

  function arrive(target: string) {
    stop()
    let landed = false
    let settled = 0
    const page = document.querySelector('.page') ?? document.body
    const align = () => {
      const heading = sectionHeading(target)
      if (!heading) return
      const panel = panelOf(heading)
      window.scrollTo({ top: Math.max(0, panel.getBoundingClientRect().top + window.scrollY - line() - SECTION_GAP) })
      if (!landed) {
        landed = true
        focusHeading(heading)
        panel.classList.add('is-arrived')
        window.setTimeout(() => panel.classList.remove('is-arrived'), 1800)
      }
      window.clearTimeout(settled)
      settled = window.setTimeout(() => (isLoading(page) ? align() : stop()), SETTLED_MS)
    }
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(align)
    const changes = new MutationObserver(() => { if (!landed) align() })
    const limit = window.setTimeout(() => stop(), LIMIT_MS)
    const takeOver = () => stop()
    stop = () => {
      stop = () => {}
      resize?.disconnect()
      changes.disconnect()
      window.clearTimeout(settled)
      window.clearTimeout(limit)
      TAKEN_OVER.forEach((type) => window.removeEventListener(type, takeOver))
    }
    TAKEN_OVER.forEach((type) => window.addEventListener(type, takeOver, { passive: true }))
    changes.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
    resize?.observe(page)
    align()
  }

  onBeforeUnmount(() => stop())
  return { arrive, cancel: () => stop() }
}
