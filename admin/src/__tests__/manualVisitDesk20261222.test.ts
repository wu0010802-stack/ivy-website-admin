// 補登參觀案件：櫃台一邊接電話一邊填（2026-12-22 後台 UI/UX）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import { api, ApiError } from '../api/client'
import ManualVisitDialog from '../components/ManualVisitDialog.vue'

const slot = (id: string, campus: string, changes: Record<string, unknown> = {}) => ({
  id, campus_key: campus, slot_date: '2099-10-01', start_time: '10:00:00', end_time: '11:00:00', capacity: 2, booked_count: 0, closed: false, ...changes,
})
const booking = (changes: Record<string, unknown> = {}) => ({
  id: 'case-old', campus_key: 'yihua', parent_name: '曾雅文', phone: '0912000015', status: 'confirmed', slot_id: 'y1',
  slot: { id: 'y1', campus_key: 'yihua', slot_date: '2099-10-01', start_time: '10:00:00', end_time: '11:00:00' }, ...changes,
})

describe('補登參觀案件對話框', () => {
  const wrappers: VueWrapper[] = []
  let slots: Record<string, ReturnType<typeof slot>[]>
  let bookings: ReturnType<typeof booking>[]

  beforeEach(() => {
    setActivePinia(createPinia())
    slots = { yihua: [slot('y1', 'yihua'), slot('y2', 'yihua', { start_time: '14:00:00', end_time: '15:00:00' })], minghua: [slot('m1', 'minghua')] }
    bookings = []
    vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
      if (path.startsWith('/admin/slots?')) return slots[new URLSearchParams(path.split('?')[1]).get('campus_key')!] as never
      if (path.startsWith('/admin/visit-requests?')) return bookings as never
      return {} as never
    })
  })
  afterEach(() => {
    wrappers.forEach((w) => w.unmount())
    wrappers.length = 0
    ElMessage.closeAll()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  const created = { id: 'new-case', status: 'confirmed', slot: { slot_date: '2099-10-01', start_time: '10:00:00', end_time: '11:00:00' } }
  const mockPost = () => vi.spyOn(api, 'post').mockResolvedValue(created as never)

  async function open(props: Record<string, unknown>) {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:rest(.*)*', component: { template: '<div />' } }] })
    const wrapper = mount(ManualVisitDialog as never, { props: { modelValue: false, 'onUpdate:modelValue': (value: boolean) => wrapper.setProps({ modelValue: value }), ...props }, global: { plugins: [ElementPlus, router] }, attachTo: document.body } as never) as VueWrapper
    wrappers.push(wrapper)
    await wrapper.setProps({ modelValue: true })
    await flushPromises()
    return { wrapper, router }
  }
  const input = (placeholder: string) => document.body.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!
  async function type(placeholder: string, value: string) {
    input(placeholder).value = value
    input(placeholder).dispatchEvent(new Event('input'))
    await flushPromises()
  }
  const select = (wrapper: VueWrapper) => wrapper.findAllComponents({ name: 'ElSelect' }).find((s) => s.props('placeholder')?.startsWith('選擇場次'))!
  async function choose(wrapper: VueWrapper, id: string) {
    select(wrapper).vm.$emit('update:modelValue', id)
    await flushPromises()
  }
  const button = (label: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!
  const dialog = () => document.body.querySelector('.manual-dialog')!

  describe('負責兩校以上', () => {
    it('沒選定校區時不替人先帶一校：先選校區，才有場次可選', async () => {
      const { wrapper } = await open({ campusKeys: ['yihua', 'minghua'] })
      expect(select(wrapper).props('disabled')).toBe(true)
      expect(dialog().textContent).toContain('先選校區，再選那一校的場次')
      expect(dialog().textContent).toContain('還沒填校區')

      wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'minghua')
      await flushPromises()
      expect(select(wrapper).props('disabled')).toBe(false)
      expect(select(wrapper).findAllComponents({ name: 'ElOption' }).map((o) => o.props('value'))).toEqual(['m1'])
    })

    it('上一次打開時場次還沒讀完就關掉，再打開沒有帶校區：照樣請人先選校區，不會一直寫讀取中', async () => {
      const { wrapper } = await open({ campusKeys: ['yihua', 'minghua'], defaultCampus: 'yihua' })
      vi.spyOn(api, 'get').mockImplementation((path: string) => (path.startsWith('/admin/slots?') ? new Promise(() => {}) : Promise.resolve({})) as never)
      wrapper.findComponent({ name: 'CampusSelect' }).vm.$emit('update:modelValue', 'minghua')
      await flushPromises()
      expect(select(wrapper).props('loading')).toBe(true)
      await wrapper.setProps({ modelValue: false })
      await wrapper.setProps({ defaultCampus: '', modelValue: true })
      await flushPromises()
      expect(select(wrapper).props('loading')).toBe(false)
      expect(dialog().textContent).toContain('先選校區，再選那一校的場次')
    })

    it('列表已經篩到某一校就帶那一校；選好的場次與完成的訊息都寫出校名', async () => {
      const success = vi.spyOn(ElMessage, 'success')
      mockPost()
      const { wrapper } = await open({ campusKeys: ['yihua', 'minghua'], defaultCampus: 'minghua' })
      await type('例如：王媽媽', '王媽媽')
      await type('0912345678', '0912345678')
      await choose(wrapper, 'm1')
      expect(dialog().textContent).toMatch(/已選：.*剩 2 組（明華校）/)
      button('補登案件').click()
      await flushPromises()
      expect(String(success.mock.calls[0]![0])).toContain('（明華校）')
    })

    it('只負責一校不顯示校區欄', async () => {
      await open({ campusKeys: ['yihua'] })
      expect(dialog().querySelector('.manual__campus')).toBeNull()
    })
  })

  describe('同一支手機已經有預約', () => {
    it('打完號碼就寫出那一筆，號碼放 header 不進網址；另一支手機的不列', async () => {
      bookings = [booking(), booking({ id: 'other', phone: '0912000099', parent_name: '別人' })]
      const { router } = await open({ campusKeys: ['yihua'] })
      await type('0912345678', '0912-000-01')
      expect(dialog().querySelector('.manual__booked')!.textContent).toBe('')
      await type('0912345678', '0912-000-015')
      const note = dialog().querySelector('.manual__booked')!.textContent!
      expect(note).toContain('這支手機已經預約')
      expect(note).toContain('曾雅文')
      expect(note).not.toContain('別人')
      const call = vi.mocked(api.get).mock.calls.find(([path]) => path.startsWith('/admin/visit-requests?'))!
      expect(call[0]).not.toContain('0912')
      expect(JSON.stringify(call[1])).toContain('0912000015')

      // 只打了電話就去看那一筆：和按取消一樣先問。
      const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
      dialog().querySelector<HTMLAnchorElement>('.manual__booked a')!.click()
      await flushPromises()
      expect(confirm).toHaveBeenCalledOnce()
      expect(router.currentRoute.value.path).toBe('/visit-requests/case-old')
    })

    it('選到同一場，送出前再問一次；不同場不問', async () => {
      bookings = [booking()]
      const post = mockPost()
      const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
      const { wrapper } = await open({ campusKeys: ['yihua'] })
      await type('例如：王媽媽', '曾先生')
      await type('0912345678', '0912000015')
      await choose(wrapper, 'y1')
      button('補登案件').click()
      await flushPromises()
      expect(confirm).toHaveBeenCalledOnce()
      expect(post).not.toHaveBeenCalled()

      await choose(wrapper, 'y2')
      button('補登案件').click()
      await flushPromises()
      expect(confirm).toHaveBeenCalledOnce()
      expect(post).toHaveBeenCalledOnce()
    })
  })

  describe('從月曆某一場補登', () => {
    it('場次已經選好；沒打任何字就關掉不用再問', async () => {
      const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
      const { wrapper } = await open({ campusKeys: ['yihua'], defaultCampus: 'yihua', defaultSlotId: 'y2' })
      expect(select(wrapper).props('modelValue')).toBe('y2')
      button('取消').click()
      await flushPromises()
      expect(confirm).not.toHaveBeenCalled()
      expect((wrapper.props() as { modelValue: boolean }).modelValue).toBe(false)
    })

    it('那一場剛好額滿就不帶', async () => {
      slots.yihua![1]!.booked_count = 2
      const { wrapper } = await open({ campusKeys: ['yihua'], defaultCampus: 'yihua', defaultSlotId: 'y2' })
      expect(select(wrapper).props('modelValue')).toBe('')
    })

    it('家長改選別場，送出時那場剛額滿：清空讓人重選，不會自己跳回月曆那一場', async () => {
      vi.spyOn(api, 'post').mockImplementation(async () => {
        slots.yihua![0]!.booked_count = 2
        throw new ApiError(409, { code: 'SLOT_FULL', message: '這個場次已額滿' } as never)
      })
      const { wrapper } = await open({ campusKeys: ['yihua'], defaultCampus: 'yihua', defaultSlotId: 'y2' })
      await type('例如：王媽媽', '王媽媽')
      await type('0912345678', '0912345678')
      await choose(wrapper, 'y1')
      button('補登案件').click()
      await flushPromises()
      expect(dialog().textContent).toContain('這個場次已額滿')
      expect(select(wrapper).props('modelValue')).toBe('')
      expect(button('補登案件').hasAttribute('disabled')).toBe(true)
    })
  })

  it('送出時那一場剛額滿：寫出原因，並清掉場次讓人重選', async () => {
    vi.spyOn(api, 'post').mockImplementation(async () => {
      slots.yihua![0]!.booked_count = 2
      throw new ApiError(409, { code: 'SLOT_FULL', message: '這個場次已額滿' } as never)
    })
    const { wrapper } = await open({ campusKeys: ['yihua'] })
    await type('例如：王媽媽', '王媽媽')
    await type('0912345678', '0912345678')
    await choose(wrapper, 'y1')
    button('補登案件').click()
    await flushPromises()
    expect(dialog().textContent).toContain('這個場次已額滿')
    expect(select(wrapper).props('modelValue')).toBe('')
    expect(dialog().textContent).toContain('還沒填參觀場次')
  })

  describe('打開後游標停在哪裡', () => {
    const opened = async (wrapper: VueWrapper) => {
      wrapper.findComponent({ name: 'ElDialog' }).vm.$emit('opened')
      await flushPromises()
    }
    it('停在家長稱呼；重新預約已經帶好家長資料，就停在場次', async () => {
      await opened((await open({ campusKeys: ['yihua'] })).wrapper)
      expect(document.activeElement).toBe(input('例如：王媽媽'))

      const again = await open({ campusKeys: ['yihua'], relatedFrom: booking() })
      await opened(again.wrapper)
      expect(select(again.wrapper).element.contains(document.activeElement)).toBe(true)
    })

    it('手機不自動聚焦，免得鍵盤蓋住半個畫面', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', media: query, addEventListener() {}, removeEventListener() {} }))
      await opened((await open({ campusKeys: ['yihua'] })).wrapper)
      expect(document.activeElement).not.toBe(input('例如：王媽媽'))
    })
  })
})
