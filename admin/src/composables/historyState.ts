import type { Router } from 'vue-router'

// 記在這一筆瀏覽歷程（history.state）的畫面狀態（2026-12-22）：點進去再返回、重新整理都還在。
// 不進網址、也不進瀏覽器儲存空間，條件裡有人名或電話也不會外流；往前走到新的一頁不會帶過去。
// vue-router 換網址時會把這裡寫的欄位一起帶著（replace 會併入目前的 state）。
export function readHistoryState(router: Router, key: string): unknown {
  return router.options.history.state[key]
}

export function writeHistoryState(key: string, value: unknown): void {
  window.history.replaceState({ ...window.history.state, [key]: value }, '')
}
