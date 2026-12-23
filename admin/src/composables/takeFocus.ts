/** 按下去的那顆鈕被換成另一顆（停止申請→恢復開放）、或因為送出中停用時，鍵盤焦點會掉回 body，下一次 Tab 要從頁首重來。
 *  動作做完把焦點接到換上來的那顆。焦點已經在別的地方（人先去做別的）就不搶。 */
export function takeFocus(target: Element | null | undefined): void {
  const active = document.activeElement
  if (target instanceof HTMLElement && (!active || active === document.body)) target.focus()
}
