import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api } from '../api/client'

// 頁首與總覽待辦的數字：給自己的內容通知未讀數（DESIGN 第六輪）。側欄「參觀案件」
// 原本掛新需求＋待園方確認，2026-10-05 拿掉「待處理」後不再有數字；家長改期申請待核准數
// 隨 2026-10-08 刪除申請流程一併拿掉。與總覽同一個來源
// （/admin/dashboard），不另開計數 API。換頁時才重抓，而且 30 秒內不重複打；案件狀態變了強制重抓。
// 總覽要的是完整彙總，透過 loadSummary 和外殼共用同一個進行中的請求：
// 進總覽時外殼的換頁刷新與總覽自己的讀取只打一次。
export const STALE_MS = 30_000

export interface OpenRequestCounts {
  my_unread_notifications?: number
}

export const useOpenRequestsStore = defineStore('openRequests', () => {
  const myNotices = ref(0)
  let fetchedAt = 0
  let inflight: Promise<OpenRequestCounts> | null = null
  // 登出（reset）後才回來的舊請求不能算數：數字與總覽彙總（含家長姓名）屬於上一位使用者。
  let session = 0
  // 最後送出的那一次讀取：先送出、較晚回來的舊回應改用它的結果。
  let latest: Promise<OpenRequestCounts> | null = null

  function apply(counts: OpenRequestCounts): void {
    myNotices.value = counts.my_unread_notifications ?? 0
    fetchedAt = Date.now()
  }

  // 讀一次完整的總覽彙總並更新側欄數字；已經有請求在路上就等同一個。
  // 讀取失敗會往上拋，總覽要把錯誤顯示出來（側欄的 refresh 自己吞掉）。
  // fresh：剛寫入（標記到場、取消…）之後的重讀，不沿用寫入前就送出的請求（2026-12-24）：那份回應沒有剛才的修改，
  // 名單會像沒標成功。被取代的舊請求回來時也改交出新的那份，不會倒退。
  function loadSummary<T extends OpenRequestCounts>(options: { fresh?: boolean } = {}): Promise<T> {
    if (!inflight || options.fresh) {
      const started = session
      const request: Promise<T> = api.get<T>('/admin/dashboard')
        .then((summary) => {
          if (started !== session) return summary
          if (latest && latest !== request) return (latest as Promise<T>).catch(() => summary)
          apply(summary)
          return summary
        })
        .finally(() => { if (inflight === request) inflight = null })
      inflight = request
      latest = request
    }
    return inflight as Promise<T>
  }

  // force：案件剛被改過，一定要重新讀。
  async function refresh(force = false): Promise<void> {
    if (!inflight && !force && Date.now() - fetchedAt < STALE_MS) return
    try {
      await loadSummary({ fresh: force })
    } catch {
      // 數字只是提醒，讀不到就維持上一次的值，不打斷操作。
    }
  }

  function reset(): void {
    myNotices.value = 0
    fetchedAt = 0
    // 下一位登入的人要重新讀，不接上一個人還在路上的請求。
    session += 1
    inflight = null
    latest = null
  }

  /** 在發布紀錄頁標了已讀：頁首的未讀數當場跟著減（'all' 歸零），不等下次重讀（2026-12-24）。 */
  function noticesRead(count: number | 'all'): void {
    myNotices.value = count === 'all' ? 0 : Math.max(0, myNotices.value - count)
  }

  return { myNotices, noticesRead, apply, loadSummary, refresh, reset }
})
