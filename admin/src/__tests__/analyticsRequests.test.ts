import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { defineComponent, h, ref } from 'vue'
import { api } from '../api/client'
import LoadFailure from '../components/analytics/LoadFailure.vue'
import { STALE_MS, provideAnalyticsRequests, useAnalyticsResource, useSamePeriod, type AnalyticsRequests } from '../components/analytics/requests'

// 成效統計整頁共用的讀取（2026-12-23）：同一個網址只打一次、換期間留著舊數字、讀失敗不清掉、幾份資料同一段期間才一起換。
const wrappers: VueWrapper[] = []
afterEach(() => { while (wrappers.length) wrappers.pop()!.unmount(); vi.restoreAllMocks(); vi.useRealTimers() })

type Report = { days: number; value: string }
type Report3 = ReturnType<typeof useAnalyticsResource<Report>>
/** 每個網址的回覆自己控制什麼時候回來。 */
function deferredApi() {
  const calls: { path: string; resolve: (value: unknown) => void; reject: (error: Error) => void }[] = []
  vi.spyOn(api, 'get').mockImplementation(((path: string) => new Promise((resolve, reject) => { calls.push({ path, resolve, reject }) })) as never)
  const answer = async (path: string, value: unknown) => {
    const index = calls.findIndex((call) => call.path === path)
    const [call] = calls.splice(index, 1)
    if (value instanceof Error) call!.reject(value)
    else call!.resolve(value)
    await flushPromises()
  }
  return { calls, answer, paths: () => calls.map((call) => call.path) }
}

function mountHost<T>(setup: () => T): T {
  let result!: T
  const Child = defineComponent({ setup() { result = setup(); return () => h('div') } })
  const Host = defineComponent({ setup: () => { provided = provideAnalyticsRequests(); return () => h(Child) } })
  wrappers.push(mount(Host))
  return result
}
let provided: AnalyticsRequests

describe('同一個網址只打一次', () => {
  it('兩個面板要同一份：打一次、兩邊都拿到；換回剛看過的期間不再打', async () => {
    const { calls, answer, paths } = deferredApi()
    const days = ref(28)
    const [first, second] = mountHost(() => [useAnalyticsResource<Report>(() => `/a?days=${days.value}`), useAnalyticsResource<Report>(() => `/a?days=${days.value}`)] as const)
    expect(paths()).toEqual(['/a?days=28'])
    await answer('/a?days=28', { days: 28, value: 'x' })
    expect([first.data.value?.value, second.data.value?.value]).toEqual(['x', 'x'])
    days.value = 7
    await flushPromises()
    await answer('/a?days=7', { days: 7, value: 'y' })
    days.value = 28
    await flushPromises()
    expect(first.data.value?.value).toBe('x')
    expect(calls).toHaveLength(0)
  })

  it('失敗的不留著：按「重新載入」真的再打一次', async () => {
    const { answer, paths } = deferredApi()
    const report = mountHost(() => useAnalyticsResource<Report>(() => '/a'))
    await answer('/a', new Error('down'))
    expect([report.failed.value, report.data.value, report.settled.value]).toEqual([true, null, true])
    void report.load()
    expect(paths()).toEqual(['/a'])
    expect(report.settled.value).toBe(false)
    await answer('/a', { days: 28, value: 'ok' })
    expect([report.failed.value, report.data.value?.value]).toEqual([false, 'ok'])
  })

  // 表上按「重新載入」讀好了，上面那一句、總覽那一格用的是同一份，也要跟著補上。
  it('一邊重新載入成功，用同一份、剛剛也讀不到的其他地方跟著補上，不再多打一次', async () => {
    const { answer, paths } = deferredApi()
    const [table, sentence, other] = mountHost(() => ['/a', '/a', '/b'].map((path) => useAnalyticsResource<Report>(() => path)) as [Report3, Report3, Report3])
    await answer('/a', new Error('down'))
    await answer('/b', new Error('down'))
    expect([table.failed.value, sentence.failed.value, other.failed.value]).toEqual([true, true, true])
    void table.load()
    expect(paths()).toEqual(['/a'])
    await answer('/a', { days: 28, value: 'ok' })
    expect([sentence.failed.value, sentence.data.value?.value]).toEqual([false, 'ok'])
    expect(other.failed.value).toBe(true)
    expect(paths()).toEqual([])
  })

  it('放超過十分鐘的不再當作現在的數字：換回那個期間會重新讀', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-23T01:00:00Z'))
    const { answer, paths } = deferredApi()
    const days = ref(28)
    const report = mountHost(() => useAnalyticsResource<Report>(() => `/a?days=${days.value}`))
    await answer('/a?days=28', { days: 28, value: 'nine' })
    vi.setSystemTime(Date.now() + STALE_MS)
    days.value = 7
    await flushPromises()
    await answer('/a?days=7', { days: 7, value: 'seven' })
    days.value = 28
    await flushPromises()
    expect(paths()).toEqual(['/a?days=28'])
    await answer('/a?days=28', { days: 28, value: 'later' })
    expect(report.data.value?.value).toBe('later')
  })

  it('整批重讀：手上有過期的才讀，舊數字留到新的回來', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-23T01:00:00Z'))
    const { answer, paths } = deferredApi()
    const report = mountHost(() => useAnalyticsResource<Report>(() => '/a'))
    await answer('/a', { days: 28, value: 'old' })
    provided.refreshIfStale()
    await flushPromises()
    expect(paths()).toEqual([])
    vi.setSystemTime(Date.now() + STALE_MS)
    provided.refreshIfStale()
    await flushPromises()
    expect([report.data.value?.value, report.updating.value]).toEqual(['old', true])
    await answer('/a', { days: 28, value: 'new' })
    expect([report.data.value?.value, report.updating.value]).toEqual(['new', false])
  })

  it('快速連換期間：先問的後到也不會蓋掉後問的', async () => {
    const { answer } = deferredApi()
    const days = ref(28)
    const report = mountHost(() => useAnalyticsResource<Report>(() => `/a?days=${days.value}`))
    days.value = 7
    await flushPromises()
    await answer('/a?days=7', { days: 7, value: 'seven' })
    await answer('/a?days=28', { days: 28, value: 'late' })
    expect(report.data.value?.value).toBe('seven')
  })

  it('還沒切到那一類不打，切過去才打', async () => {
    const { paths } = deferredApi()
    const active = ref(false)
    mountHost(() => useAnalyticsResource<Report>(() => '/a', () => active.value))
    expect(paths()).toEqual([])
    active.value = true
    await flushPromises()
    expect(paths()).toEqual(['/a'])
  })
})

describe('幾份資料同一段期間才一起換', () => {
  function mountPair(lead?: 'main') {
    const days = ref(28)
    const shown = mountHost(() => useSamePeriod({
      main: useAnalyticsResource<Report>(() => `/main?days=${days.value}`),
      side: useAnalyticsResource<Report>(() => `/side?days=${days.value}`),
    }, () => days.value, lead))
    return { days, values: () => shown.value && [shown.value.main?.value ?? null, shown.value.side?.value ?? null] }
  }

  it('一份先回來時不動，兩份都到了才一起換', async () => {
    const { answer } = deferredApi()
    const { days, values } = mountPair()
    await answer('/side?days=28', { days: 28, value: 's28' })
    expect(values()).toBeNull()
    await answer('/main?days=28', { days: 28, value: 'm28' })
    expect(values()).toEqual(['m28', 's28'])
    days.value = 7
    await flushPromises()
    await answer('/main?days=7', { days: 7, value: 'm7' })
    expect(values()).toEqual(['m28', 's28'])
    await answer('/side?days=7', { days: 7, value: 's7' })
    expect(values()).toEqual(['m7', 's7'])
  })

  it('讀不到的那一份是 null；主要那一份讀不到時整組留在上一段', async () => {
    const { answer } = deferredApi()
    const { days, values } = mountPair('main')
    await answer('/main?days=28', { days: 28, value: 'm28' })
    await answer('/side?days=28', new Error('down'))
    expect(values()).toEqual(['m28', null])
    days.value = 7
    await flushPromises()
    await answer('/main?days=7', new Error('down'))
    await answer('/side?days=7', { days: 7, value: 's7' })
    expect(values()).toEqual(['m28', null])
  })
})

describe('讀不到的一行提示', () => {
  const text = (props: { message: string; stale?: string }) => {
    const wrapper = mount(LoadFailure, { props, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    expect(wrapper.attributes('role')).toBe('alert')
    return wrapper.get('p').text()
  }

  it('手上還有上一段的數字時寫明是哪一段；數字開頭的期間和中文之間空一格', () => {
    expect(text({ message: '讀不到網頁速度。' })).toBe('讀不到網頁速度。')
    expect(text({ message: '讀不到網頁速度。', stale: '2026/11/26–2026/12/23' })).toBe('讀不到網頁速度。下面還是 2026/11/26–2026/12/23 的數字。')
    expect(text({ message: '讀不到近 7 天的造訪統計。', stale: '近 28 天（2026/11/26–2026/12/23）' })).toBe('讀不到近 7 天的造訪統計。下面還是近 28 天（2026/11/26–2026/12/23）的數字。')
    expect(text({ message: '讀不到網站來源。', stale: '「第一次進站」2026/11/26–2026/12/23' })).toBe('讀不到網站來源。下面還是「第一次進站」2026/11/26–2026/12/23 的數字。')
  })

  it('按「重新載入」叫面板再讀一次', async () => {
    const wrapper = mount(LoadFailure, { props: { message: '讀不到。' }, global: { plugins: [ElementPlus] } })
    wrappers.push(wrapper)
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('retry')).toHaveLength(1)
  })
})
