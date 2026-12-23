// 生日與參觀日期打民國年：紙本寫 111/05/03，存進去要是 2022-05-03，不能變成西元 111 年。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import DateInput from '../components/DateInput.vue'
import { birthdayDisabled, birthdayStart, visitBirthdayDisabled } from '../utils/birthday'
import { typedDate } from '../utils/typedDate'

describe('打字的日期', () => {
  it.each([
    ['111/05/03', '2022-05-03'],
    ['111/5/3', '2022-05-03'],
    ['１１１．５．３', '2022-05-03'],
    ['民國111年5月3日', '2022-05-03'],
    ['1110503', '2022-05-03'],
    ['113/02/29', '2024-02-29'],
    ['2022/5/3', '2022-05-03'],
    ['20220503', '2022-05-03'],
  ])('「%s」是 %s', (text, day) => {
    expect(typedDate(text)).toBe(day)
  })

  it.each(['', '5/3', '22/5/3', '990503', '111/02/30', '111/13/01', '明天'])('「%s」不猜', (text) => {
    expect(typedDate(text)).toBeNull()
  })
})

describe('生日欄', () => {
  const wrappers: VueWrapper[] = []
  afterEach(() => {
    wrappers.forEach((w) => w.unmount())
    wrappers.length = 0
    vi.useRealTimers()
    document.body.innerHTML = ''
  })
  const at = (now: string) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(now))
  }

  it('不能選還沒到的日子與 18 年前；打開時停在 4 年前', () => {
    at('2026-12-22T10:30:00+08:00')
    expect(birthdayDisabled(new Date('2026-12-23T00:00:00+08:00'))).toBe(true)
    expect(birthdayDisabled(new Date('2026-12-22T00:00:00+08:00'))).toBe(false)
    expect(birthdayDisabled(new Date('2008-12-23T00:00:00+08:00'))).toBe(false)
    expect(birthdayDisabled(new Date('2008-12-20T00:00:00+08:00'))).toBe(true)
    expect(birthdayStart().getFullYear()).toBe(2022)
  })

  it('招生訪視可以補登好幾年前的：下限固定 2000-01-01，不跟著今天往後移', () => {
    at('2026-12-22T10:30:00+08:00')
    expect(visitBirthdayDisabled(new Date('2026-12-23T00:00:00+08:00'))).toBe(true)
    expect(visitBirthdayDisabled(new Date('2005-06-01T00:00:00+08:00'))).toBe(false)
    expect(visitBirthdayDisabled(new Date(2000, 0, 1))).toBe(false)
    expect(visitBirthdayDisabled(new Date(1999, 11, 31))).toBe(true)
    // 西元 111 年（民國年沒有換算時）擋得住。
    expect(visitBirthdayDisabled(new Date('0111-05-03T00:00:00Z'))).toBe(true)
  })

  async function mountInput(modelValue: string | null = null, disabledDate = birthdayDisabled) {
    const onUpdate = vi.fn()
    const wrapper = mount(DateInput, {
      props: { modelValue, 'onUpdate:modelValue': onUpdate },
      attrs: { disabledDate, 'aria-label': '生日' },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    wrappers.push(wrapper)
    await flushPromises()
    return { input: wrapper.get('input'), onUpdate }
  }

  it('打 111/05/03 離開欄位，存成 2022-05-03', async () => {
    const { input, onUpdate } = await mountInput()
    ;(input.element as HTMLInputElement).value = '111/05/03'
    await input.trigger('input')
    await input.trigger('change')
    await flushPromises()
    expect(onUpdate).toHaveBeenLastCalledWith('2022-05-03')
  })

  it('打 1110503 按 Enter 也一樣', async () => {
    const { input, onUpdate } = await mountInput()
    await input.trigger('focus')
    ;(input.element as HTMLInputElement).value = '1110503'
    await input.trigger('input')
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' })
    await flushPromises()
    expect(onUpdate).toHaveBeenLastCalledWith('2022-05-03')
  })

  // 日期元件自己解讀時很寬鬆：少打一碼的「11/5/3」會變成 2003-11-05，「2022/2/30」變成 3 月 2 日。
  it.each(['11/5/3', '5/3', '2022/2/30', '2022/5', '明天'])('「%s」認不出來或沒有那一天：不收，欄位回到原來的值', async (typed) => {
    for (const [before, shown] of [[null, ''], ['2022-05-03', '2022-05-03']] as const) {
      const { input, onUpdate } = await mountInput(before, visitBirthdayDisabled)
      ;(input.element as HTMLInputElement).value = typed
      await input.trigger('input')
      await input.trigger('change')
      await flushPromises()
      expect(onUpdate.mock.calls.filter(([value]) => value), typed).toEqual([])
      expect((input.element as HTMLInputElement).value).toBe(shown)
    }
  })

  // 三個對話框都在範本裡直接呼叫 birthdayStart()：表單欄位掛上後會再畫一次，每次給不同的 Date，
  // 日曆就會翻回 4 年前，照著點日子會把 2020-03 的生日存成 2022-12。
  it.each([
    ['已有生日，停在那個月、標出那一天', '2020-03-10', '2020', 'March', '10'],
    ['還沒填，停在 4 年前', null, '2022', 'December', undefined],
  ])('在表單裡打開日曆：%s', async (_name, birthday, year, month, marked) => {
    at('2026-12-22T10:30:00+08:00')
    const Form = defineComponent({
      components: { DateInput },
      setup: () => ({ birthday, birthdayStart }),
      template: '<el-form><el-form-item label="生日"><DateInput :model-value="birthday" :default-value="birthdayStart()" /></el-form-item></el-form>',
    })
    const wrapper = mount(Form, { global: { plugins: [ElementPlus] }, attachTo: document.body })
    wrappers.push(wrapper)
    await flushPromises()
    await wrapper.get('input').trigger('focus')
    await flushPromises()
    const labels = Array.from(document.querySelectorAll('.el-date-picker__header-label'), (label) => label.textContent?.trim())
    expect(labels).toEqual([year, month])
    expect(document.querySelector('.el-date-table td.current')?.textContent?.trim()).toBe(marked)
  })

  it('清空照樣是清除', async () => {
    const { input, onUpdate } = await mountInput('2022-05-03')
    ;(input.element as HTMLInputElement).value = ''
    await input.trigger('input')
    await input.trigger('change')
    await flushPromises()
    expect(onUpdate).toHaveBeenLastCalledWith(null)
  })

  it('年份不合理的不收', async () => {
    const { input, onUpdate } = await mountInput()
    ;(input.element as HTMLInputElement).value = '1911/05/03'
    await input.trigger('input')
    await input.trigger('change')
    await flushPromises()
    expect(onUpdate).not.toHaveBeenCalled()
  })
})
