import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRequestSequence } from '../composables/useRequestSequence'

// 招生統計各分頁自己的讀取（2026-12-23）。規則和成效統計（analytics/requests.ts）同一套，差在這裡的資料分校區：
// - 換校區、學年或學期（scope）先清空再讀：別校的數字不能留在畫面上（規格 R15）。
// - 同一批資料裡只換條件（detail，例如參考月份）、或隔太久切回來重讀：舊數字留著，讀好才換；讀不到也不清掉。
// - 沒打開的分頁不讀；打開過、放超過十分鐘再切回來就重讀（這一頁常常開著過夜，隔天「近 30 天」還停在昨天）。
export const STALE_MS = 10 * 60_000

export interface StatsDataOptions<T> {
  /** 看的是哪一批資料：校區、學年、學期。空字串＝還沒有可以讀的（沒有校區）。 */
  scope: () => string
  /** 同一批資料裡的條件。 */
  detail?: () => string
  /** 要用這份資料的分頁打開著。 */
  active: () => boolean
  load: () => Promise<T>
}

export function useStatsData<T>(options: StatsDataOptions<T>) {
  const requests = useRequestSequence()
  const data = shallowRef<T | null>(null)
  const loading = ref(false)
  const failed = ref(false)
  let requested = ''
  let readAt = 0
  const wanted = () => `${options.scope()}|${options.detail?.() ?? ''}`

  async function reload() {
    const request = requests.begin()
    requested = wanted()
    failed.value = false
    if (!options.scope()) {
      loading.value = false
      return
    }
    loading.value = true
    try {
      const result = await options.load()
      if (!requests.isCurrent(request)) return
      data.value = result
      readAt = Date.now()
    } catch {
      if (requests.isCurrent(request)) failed.value = true
    } finally {
      if (requests.isCurrent(request)) loading.value = false
    }
  }

  const stale = () => data.value !== null && Date.now() - readAt >= STALE_MS
  function readIfNeeded() {
    if (options.active() && (requested !== wanted() || stale())) void reload()
  }

  // 換了一批就先清空：就算那個分頁現在沒打開，切回去也不能先閃出上一校的數字。
  watch(options.scope, () => {
    requests.begin()
    data.value = null
    failed.value = false
    loading.value = false
    requested = ''
  }, { flush: 'sync' })
  // post：上一頁一次換好幾個條件（校區、分頁、篩選、頁碼）時，等都換好才讀一次。
  watch([wanted, options.active], readIfNeeded, { immediate: true, flush: 'post' })

  /** 別的分頁改了資料（例如記錄了聯絡）：下次打開重讀；正開著就馬上在背景重讀。 */
  function invalidate() {
    requested = ''
    readIfNeeded()
  }

  function onVisible() {
    if (document.visibilityState === 'visible' && stale()) invalidate()
  }
  onMounted(() => document.addEventListener('visibilitychange', onVisible))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))

  return {
    data,
    loading,
    failed,
    reload,
    invalidate,
    /** 手上有舊的、正在讀新的：畫面留著、淡一點。 */
    updating: computed(() => loading.value && data.value !== null),
  }
}
