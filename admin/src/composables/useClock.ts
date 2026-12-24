import { onBeforeUnmount, ref, type Ref } from 'vue'

/** 現在時間，每 30 秒更新一次：櫃台常整天開著同一頁，場次一開始、一結束，畫面要自己跟著變，不必重新整理。
 *  now 可以直接改（換日、切回分頁時馬上對時）。 */
export function useClock(intervalMs = 30_000): Ref<number> {
  const now = ref(Date.now())
  const timer = window.setInterval(() => { now.value = Date.now() }, intervalMs)
  onBeforeUnmount(() => window.clearInterval(timer))
  return now
}
