/** 觸控裝置：程式不替人聚焦輸入欄，一聚焦就跳鍵盤、蓋掉半個畫面。 */
export const touchDevice = (): boolean => Boolean(window.matchMedia?.('(pointer: coarse)')?.matches)

/** 對話框打開後把游標放進第一個要填的欄位，邊講電話就能直接打。掛在 el-dialog 的 @opened：
 *  更早做的話，Element Plus 會再把焦點拉回視窗外框。 */
export function focusField(field: { focus: () => void } | null | undefined): void {
  if (!touchDevice()) field?.focus()
}
