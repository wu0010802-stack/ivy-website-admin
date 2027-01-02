// 伺服器先送出來的欄位，在程式接手（hydration）之前就能填；網路慢時 v-model 接手會用空白的初始狀態蓋掉
// 家長已經填的電話、日期、Email、下拉與勾選（只有 type="text" 與 textarea 會留著）。
// 用法：onBeforeMount 先讀現值存著，onMounted 再寫進狀態。不要在 onBeforeMount 就改狀態：首幀要和伺服器畫面一致。
// 站內換頁時欄位還不存在，讀到的是空值，不影響。

/** 一個輸入框或下拉目前的值；找不到就是空字串。 */
export function readPrefilled(el: Element | null | undefined): string {
  return el ? (el as HTMLInputElement | HTMLSelectElement).value ?? '' : ''
}

/** 同一個 name 的單選／複選目前勾了哪些值。 */
export function readPrefilledChoices(name: string, root: ParentNode = document): string[] {
  return [...root.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)].filter(input => input.checked).map(input => input.value)
}
