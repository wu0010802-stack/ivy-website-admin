// 招生統計各分頁自己的讀取（2026-12-23）：什麼時候清空、什麼時候留著舊的、什麼時候才讀。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, reactive } from 'vue'
import { STALE_MS, useStatsData } from '../admissions/useStatsData'
import { deferred } from './admissionsTestKit'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-23T09:00:00+08:00'))
})
afterEach(() => { vi.useRealTimers() })

function setup(load: () => Promise<string>, initial = { scope: 'yihua', detail: '', active: true }) {
  const state = reactive({ ...initial })
  let api!: ReturnType<typeof useStatsData<string>>
  const wrapper = mount(defineComponent({
    setup() {
      api = useStatsData({ scope: () => state.scope, detail: () => state.detail, active: () => state.active, load })
      return () => h('div')
    },
  }))
  return { state, api, wrapper }
}

describe('useStatsData', () => {
  it('換校區先清空再讀：別校的數字不能留著；晚到的舊回應丟掉', async () => {
    const answers = [deferred<string>(), deferred<string>()]
    let index = 0
    const { state, api } = setup(() => answers[index++]!.promise)
    state.scope = 'minghua'
    await nextTick()
    answers[1]!.resolve('明華')
    await flushPromises()
    answers[0]!.resolve('義華')
    await flushPromises()
    expect(api.data.value).toBe('明華')

    index = 0
    answers[0] = deferred<string>()
    state.scope = 'renwu'
    // 同步就清：切回那一頁不會先閃出上一校。
    expect(api.data.value).toBeNull()
  })

  it('同一批資料換條件：舊的留著、標成更新中；讀不到也不清掉', async () => {
    let answer: () => Promise<string> = async () => '最新'
    const { state, api } = setup(() => answer())
    await flushPromises()
    const slow = deferred<string>()
    answer = () => slow.promise
    state.detail = '115.08'
    await nextTick()
    expect([api.data.value, api.updating.value]).toEqual(['最新', true])
    slow.resolve('115.08 的')
    await flushPromises()
    expect([api.data.value, api.updating.value]).toEqual(['115.08 的', false])

    answer = async () => { throw new Error('network') }
    state.detail = '115.07'
    await flushPromises()
    expect([api.data.value, api.failed.value]).toEqual(['115.08 的', true])
    answer = async () => '115.07 的'
    await api.reload()
    expect([api.data.value, api.failed.value]).toEqual(['115.07 的', false])
  })

  it('沒打開的分頁不讀；打開才讀，切走再回來不重讀，放超過十分鐘才重讀', async () => {
    const load = vi.fn(async () => '數字')
    const { state } = setup(load, { scope: 'yihua', detail: '', active: false })
    await flushPromises()
    expect(load).not.toHaveBeenCalled()
    state.active = true
    await flushPromises()
    state.active = false
    await flushPromises()
    state.active = true
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(1)
    state.active = false
    await flushPromises()
    vi.setSystemTime(Date.now() + STALE_MS)
    state.active = true
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('沒打開時換了校區：不讀，但舊數字已經清掉', async () => {
    const load = vi.fn(async () => '數字')
    const { state, api } = setup(load)
    await flushPromises()
    state.active = false
    await flushPromises()
    state.scope = 'minghua'
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(1)
    expect(api.data.value).toBeNull()
    state.active = true
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('invalidate：開著就馬上在背景重讀，沒開著等打開才讀', async () => {
    const load = vi.fn(async () => '數字')
    const { state, api } = setup(load)
    await flushPromises()
    api.invalidate()
    expect(api.data.value).toBe('數字')
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(2)
    state.active = false
    await flushPromises()
    api.invalidate()
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(2)
    state.active = true
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('還沒有校區：不讀、不轉圈；卸載後不再聽瀏覽器分頁切換', async () => {
    const load = vi.fn(async () => '數字')
    const { state, api, wrapper } = setup(load, { scope: '', detail: '', active: true })
    await flushPromises()
    expect([load.mock.calls.length, api.loading.value]).toEqual([0, false])
    state.scope = 'yihua'
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + STALE_MS)
    wrapper.unmount()
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(load).toHaveBeenCalledTimes(1)
  })
})
