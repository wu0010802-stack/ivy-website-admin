// 成效統計頁面裡「某一張表」的找法，類內目次、手機的黏住列與從總覽點過來的捲動共用（2026-12-23）。

/** 捲到某一張表時，它的上緣離黏住的那條線多遠。 */
export const SECTION_GAP = 12

// 被 v-show 收起來的分類（style="display: none"）裡的標題不算；不用 offsetParent，測試環境沒有版面。
export const isShown = (el: Element) => !el.closest('[style*="display: none"]')

export function sectionHeading(target: string): HTMLElement | null {
  const el = document.getElementById(target)
  return el && isShown(el) ? el : null
}

export const panelOf = (el: HTMLElement) => el.closest<HTMLElement>('.panel') ?? el

/** 頁面上還有沒有正在讀的面板。 */
export const isLoading = (root: ParentNode) => [...root.querySelectorAll('[aria-busy="true"]')].some(isShown)

/** 鍵盤與讀屏接著從那張表往下走，不是留在點的那個連結上。 */
export function focusHeading(el: HTMLElement) {
  el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
}
