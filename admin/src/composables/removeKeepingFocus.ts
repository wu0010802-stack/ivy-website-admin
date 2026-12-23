import { nextTick } from 'vue'

/**
 * 清單的「移除」：拿掉之後焦點移到遞補上來的那一項（移除的是最後一項就到前一項）的標題列，
 * 清單空了停在清單本身，鍵盤操作不會掉回整頁最上面。焦點不放在下一項的「移除」上，連按才不會多刪一項。
 */
export async function removeKeepingFocus<T>(list: T[], index: number, root: HTMLElement | null | undefined): Promise<void> {
  list.splice(index, 1)
  if (!root) return
  await nextTick()
  const row = root.querySelector<HTMLElement>(`[data-list-item="${Math.min(index, list.length - 1)}"]`)
  const target = row?.querySelector<HTMLElement>('.repeat-item__toggle') ?? row?.querySelector<HTMLElement>('.repeat-item__head') ?? root
  if (target.tabIndex < 0) target.tabIndex = -1
  target.focus()
}
