import { computed, inject, provide, ref, shallowRef, watch, type InjectionKey, type Ref } from 'vue'
import { api } from '../../api/client'
import { useRequestSequence } from '../../composables/useRequestSequence'

// 成效統計整頁共用的讀取（2026-12-23）。總覽和各分類要的是同一份資料（/analytics/engagement、/analytics/traffic…），
// 同一個網址在這一頁裡只打一次：換分類、換回剛看過的期間都直接用手上那一份，不再重等。
// 離開太久再切回來時整批重讀（refresh）：畫面留著舊數字、淡一點，讀好才換。
// 沒有 provide 的地方（單獨掛一個面板）照舊每次直接打 API。
export interface AnalyticsRequests {
  get: <T>(path: string) => Promise<T>
  /** 每次 refresh 加一，面板跟著重讀。 */
  version: Readonly<Ref<number>>
  refresh: () => void
}

const REQUESTS: InjectionKey<AnalyticsRequests> = Symbol('analytics-requests')

export function provideAnalyticsRequests(): AnalyticsRequests {
  const pending = new Map<string, Promise<unknown>>()
  const version = ref(0)
  const requests: AnalyticsRequests = {
    get: <T>(path: string) => {
      const known = pending.get(path)
      if (known) return known as Promise<T>
      const request = api.get<T>(path)
      pending.set(path, request)
      // 失敗的不留：按「重新載入」要真的再打一次。
      request.catch(() => { if (pending.get(path) === request) pending.delete(path) })
      return request
    },
    version,
    refresh: () => {
      pending.clear()
      version.value += 1
    },
  }
  provide(REQUESTS, requests)
  return requests
}

const NEVER_REFRESHED = ref(0)

export function useAnalyticsRequests(): AnalyticsRequests {
  return inject(REQUESTS, null) ?? { get: (path) => api.get(path), version: NEVER_REFRESHED, refresh: () => {} }
}

/**
 * 一份統計的讀取狀態。換期間時 data 留著上一次的（updating），讀失敗也不清掉（failed）：
 * 畫面要寫出「下面還是哪一段期間的數字」，不要整塊換成一個紅框。
 * active 是 false 時不讀（還沒切到那一類）。
 */
export function useAnalyticsResource<T>(path: () => string, active: () => boolean = () => true) {
  const requests = useAnalyticsRequests()
  const sequence = useRequestSequence()
  const data = shallowRef<T | null>(null)
  const loading = ref(false)
  const failed = ref(false)
  const wanted = () => `${requests.version.value} ${path()}`
  let requested = ''

  async function load() {
    const request = sequence.begin()
    requested = wanted()
    loading.value = true
    failed.value = false
    try {
      const result = await requests.get<T>(path())
      if (sequence.isCurrent(request)) data.value = result
    } catch {
      if (sequence.isCurrent(request)) failed.value = true
    } finally {
      if (sequence.isCurrent(request)) loading.value = false
    }
  }

  watch([wanted, active], () => { if (active() && requested !== wanted()) void load() }, { immediate: true })

  return {
    data,
    loading,
    failed,
    load,
    /** 手上有舊的、正在讀新的。 */
    updating: computed(() => loading.value && data.value !== null),
    /** 至少有過一次結果（讀到或讀失敗）。 */
    settled: computed(() => data.value !== null || (failed.value && !loading.value)),
  }
}

type Resource<T> = Pick<ReturnType<typeof useAnalyticsResource<T>>, 'data' | 'loading' | 'failed'>
type Period = { days: number }

/**
 * 同一個畫面用到好幾份資料時，一定要是同一段期間的（2026-12-23）：全部都有結果才一起換。
 * 換期間時各支 API 先後回來、或其中一支讀不到，都不會出現「28 天的造訪配 7 天的電話」。
 * 讀不到的那一份是 null，由畫面自己寫「暫時讀不到」；lead 指定的主要那一份讀不到時，整組留在上一段。
 */
export function useSamePeriod<M extends Record<string, Period>>(
  resources: { [K in keyof M]: Resource<M[K]> }, days: () => number, lead?: keyof M & string,
) {
  type Shown = { [K in keyof M]: M[K] | null }
  const shown = shallowRef<Shown | null>(null)
  const all = Object.entries(resources) as [string, Resource<Period>][]
  watch(all.flatMap(([, item]) => [item.data, item.loading]), () => {
    if (all.some(([, item]) => item.loading.value)) return
    const current = Object.fromEntries(all.map(([key, item]) =>
      [key, !item.failed.value && item.data.value?.days === days() ? item.data.value : null]))
    if (lead ? !current[lead] : !Object.values(current).some(Boolean)) return
    shown.value = current as Shown
  }, { immediate: true })
  return shown
}
