// 案件列表、右側預覽與案件頁：櫃台一邊接電話一邊處理（2026-12-22 後台 UI/UX）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { ElMessageBox } from 'element-plus'
import VisitRequestsView from '../views/VisitRequestsView.vue'
import VisitDetailView from '../views/VisitDetailView.vue'
import ManualVisitDialog from '../components/ManualVisitDialog.vue'
import RecordDialog from '../components/admissions/RecordDialog.vue'
import { ApiError } from '../api/client'
import { SEARCH_HEADER } from '../api/searchHeader'
import { testUser } from './fixtures'
import { button, cleanup, mockGet, mockPost, pathsTo, queryOf, visit as admissionsVisit } from './admissionsTestKit'
import { caseRoutes, futureSlot, mountRoutes, pastSlot, VISIT_ID, visitCase } from './visitCaseKit'

const VIEWS = { list: VisitRequestsView, detail: VisitDetailView }
const VIEWER = testUser('readonly', { campus_keys: ['yihua'] })

// 1280 以上才有右側預覽。
function stubViewport(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query === '(min-width: 1280px)', media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }))
}
beforeEach(() => stubViewport(false))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear() })

describe('案件頁：參觀時間旁的「改場次」、說明裡的「取消預約」', () => {
  const otherSlot = { id: 's-other', campus_key: 'yihua', slot_date: '2099-10-08', start_time: '14:00:00', end_time: '15:00:00', capacity: 2, booked_count: 0, closed: false }
  async function mountCase(extra: Record<string, unknown> = {}, user = undefined as ReturnType<typeof testUser> | undefined) {
    mockGet({ ...caseRoutes(visitCase(extra)), '/admin/slots': [otherSlot] })
    return mountRoutes(`/visit-requests/${VISIT_ID}`, VIEWS, { user })
  }
  it('改場次：打開下面的改期表單，焦點直接在場次選單裡', async () => {
    const { wrapper } = await mountCase()
    // 第一行就有，不用往下捲；取消不放在這裡，它留在最底、和主動作分開。
    expect(wrapper.findAll('.detail__when button').map((b) => b.text())).toEqual(['改場次'])
    expect(wrapper.find('#visit-reschedule-title').exists()).toBe(false)
    await button(wrapper, '改場次')!.trigger('click')
    await flushPromises()
    const form = wrapper.get('.reschedule')
    expect(form.get('#visit-reschedule-title').text()).toBe('改期（換場次）')
    expect(form.get('.el-select').element.contains(document.activeElement)).toBe(true)
  })

  it('說明裡的「取消預約」只是帶到最底下那顆：焦點移過去，還沒開始取消', async () => {
    const { wrapper } = await mountCase()
    const prompt = vi.spyOn(ElMessageBox, 'prompt').mockRejectedValue('cancel' as never)
    await wrapper.get('.case-hero__note a').trigger('click')
    expect(document.activeElement).toBe(button(wrapper, '取消預約')!.element)
    expect(prompt).not.toHaveBeenCalled()
    await button(wrapper, '取消預約')!.trigger('click')
    expect(prompt).toHaveBeenCalledTimes(1)
  })

  it('表單已經展開、人捲到別處再按一次「改場次」：捲回表單，焦點也回來', async () => {
    const { wrapper } = await mountCase()
    await button(wrapper, '改場次')!.trigger('click')
    await flushPromises()
    const intoView = vi.fn()
    wrapper.get('.reschedule').element.scrollIntoView = intoView
    ;(document.activeElement as HTMLElement).blur()
    await button(wrapper, '改場次')!.trigger('click')
    await flushPromises()
    expect(intoView).toHaveBeenCalled()
    expect(wrapper.get('.reschedule .el-select').element.contains(document.activeElement)).toBe(true)
  })

  it('手機不自動聚焦場次選單，免得一按就跳鍵盤；焦點停在表單標題', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }))
    const { wrapper } = await mountCase()
    await button(wrapper, '改場次')!.trigger('click')
    await flushPromises()
    expect(document.activeElement?.id).toBe('visit-reschedule-title')
  })

  it('已取消的案件、只能看的帳號都沒有', async () => {
    const cancelled = await mountCase({ status: 'cancelled', cancelled_at: '2026-10-02T08:25:00Z' })
    expect(button(cancelled.wrapper, '改場次')).toBeUndefined()
    cleanup()
    const viewer = await mountCase({}, VIEWER)
    expect(button(viewer.wrapper, '改場次')).toBeUndefined()
  })

  it('讀取失敗可以按「重新載入」；找不到的案件重讀也不會有，不放', async () => {
    let answer: () => unknown = () => { throw new ApiError(500, null) }
    mockGet({ [`/admin/visit-requests/${VISIT_ID}`]: () => answer(), [`/admin/visit-requests/${VISIT_ID}/contact-notes`]: [] })
    const { wrapper } = await mountRoutes(`/visit-requests/${VISIT_ID}`, VIEWS)
    expect(wrapper.text()).toContain('無法讀取案件')
    answer = () => visitCase()
    await button(wrapper, '重新載入')!.trigger('click')
    await flushPromises()
    expect(wrapper.get('.detail__title').text()).toContain('林小姐')
    cleanup()

    mockGet({ [`/admin/visit-requests/${VISIT_ID}`]: () => { throw new ApiError(404, { code: 'NOT_FOUND' }) } })
    const missing = await mountRoutes(`/visit-requests/${VISIT_ID}`, VIEWS)
    expect(missing.wrapper.text()).toContain('找不到這筆案件')
    expect(button(missing.wrapper, '重新載入')).toBeUndefined()
  })
})

describe('案件頁首：預定聯絡旁邊寫上次聯絡了什麼', () => {
  const note = (id: string, text: string, at: string) => ({ id, note: text, created_at: at, created_by: null, created_by_email: null, created_by_display_name: null })
  const FOLLOW_UP = { follow_up_at: '2020-01-01T01:00:00Z' }
  const lastContact = async (extra: Record<string, unknown>, notes: unknown[]) => {
    mockGet(caseRoutes(visitCase(extra), notes))
    const { wrapper } = await mountRoutes(`/visit-requests/${VISIT_ID}`, VIEWS)
    const line = wrapper.find('.detail__last-contact')
    const shown = line.exists() ? line.text() : null
    cleanup()
    return shown
  }
  it('取最新一筆：打給家長之前就看得到上次談到哪裡，不用往下捲', async () => {
    const notes = [note('n2', '家長說跟先生討論後，下週決定', '2020-01-02T03:30:00Z'), note('n1', '沒接', '2020-01-01T03:00:00Z')]
    expect(await lastContact(FOLLOW_UP, notes)).toBe('上次聯絡 2020/01/02 11:30：家長說跟先生討論後，下週決定')
  })
  it('還沒有紀錄，或沒有排下次聯絡：不寫這一行', async () => {
    expect(await lastContact(FOLLOW_UP, [])).toBeNull()
    expect(await lastContact({}, [note('n1', '沒接', '2020-01-01T03:00:00Z')])).toBeNull()
  })
})

describe('案件頁首：參觀那天後來改成休假', () => {
  // 家長不能照常來，但案件頁只寫原本的時間：接電話的人會跟家長說「那天見」。
  const notice = async (extra: Record<string, unknown>) => {
    mockGet(caseRoutes(visitCase(extra)))
    const { wrapper } = await mountRoutes(`/visit-requests/${VISIT_ID}`, VIEWS)
    const line = wrapper.find('.detail__day-closed')
    const shown = line.exists() ? line.text() : null
    cleanup()
    return shown
  }
  it('參觀時間下面寫出來；沒有休假的、已經取消的不寫', async () => {
    expect(await notice({ day_closed: true })).toBe('這天休假，請聯絡家長改期或取消')
    expect(await notice({ day_closed: false })).toBeNull()
    expect(await notice({ day_closed: true, status: 'cancelled', cancelled_at: '2026-10-02T08:25:00Z' })).toBeNull()
  })
})

describe('案件列表', () => {
  const row = (id: string, parent_name: string, extra: Record<string, unknown> = {}) => visitCase({ id, parent_name, ...extra })
  const manualDialog = (wrapper: VueWrapper) => wrapper.findAllComponents(ManualVisitDialog).some((dialog) => dialog.props('modelValue'))

  it('從總覽「補登案件」進來直接打開對話框，後面的清單照樣是「接下來」；網址不留參數，重新整理不會再跳出來', async () => {
    mockGet({ '/admin/visit-requests': [], '/admin/visit-requests/view-counts': {}, '/admin/slots': [] })
    const { wrapper, router } = await mountRoutes('/visit-requests?group=upcoming&new=1', VIEWS)
    expect(manualDialog(wrapper)).toBe(true)
    expect(wrapper.get('.status-tab.is-active').attributes('data-group')).toBe('upcoming')
    expect(router.currentRoute.value.query).toEqual({})
  })

  it('不能處理案件的帳號帶著 new=1 進來，不會打開', async () => {
    mockGet({ '/admin/visit-requests': [], '/admin/visit-requests/view-counts': {} })
    const { wrapper } = await mountRoutes('/visit-requests?group=upcoming&new=1', VIEWS, { user: VIEWER })
    expect(manualDialog(wrapper)).toBe(false)
  })

  it('在「接下來」找不到：一鍵換到「全部」再找，搜尋字留著', async () => {
    const get = mockGet({
      '/admin/visit-requests': (path: string) => (queryOf(path).get('view') ? [] : [row('r1', '曾雅文', { status: 'cancelled' })]),
      '/admin/visit-requests/view-counts': {},
    })
    const { wrapper } = await mountRoutes('/visit-requests', VIEWS)
    // 沒有搜尋、只是這個頁籤沒有案件：不用提議換頁籤。
    expect(button(wrapper, '到「全部」找')).toBeUndefined()
    await wrapper.get('.filter-field--search input').setValue('曾雅文')
    await new Promise((resolve) => setTimeout(resolve, 350))
    await flushPromises()
    await button(wrapper, '到「全部」找')!.trigger('click')
    await flushPromises()
    expect(wrapper.get('.status-tab.is-active').text()).toContain('全部')
    expect((wrapper.get('.filter-field--search input').element as HTMLInputElement).value).toBe('曾雅文')
    const last = get.mock.calls.filter(([path]) => String(path).startsWith('/admin/visit-requests?')).at(-1)!
    expect(queryOf(String(last[0])).get('view')).toBeNull()
    expect((last as unknown[])[1]).toMatchObject({ headers: { [SEARCH_HEADER]: encodeURIComponent(JSON.stringify({ q: '曾雅文' })) } })
    expect(wrapper.findAll('.visit-row')).toHaveLength(1)
    expect(button(wrapper, '到「全部」找')).toBeUndefined()
  })

  it('換頁籤後，報讀軟體唸出現在是哪一組、有幾件', async () => {
    mockGet({
      '/admin/visit-requests': (path: string) => (queryOf(path).get('view') === 'past' ? [row('r2', '張小姐', { slot: pastSlot, slot_id: pastSlot.id })] : [row('r1', '吳先生'), row('r3', '李媽媽')]),
      '/admin/visit-requests/view-counts': {},
    })
    const { wrapper } = await mountRoutes('/visit-requests', VIEWS)
    const status = () => wrapper.get('.requests-filters [role="status"]').text()
    expect(status()).toBe('接下來，本頁 2 件')
    await wrapper.get('.status-tab[data-group="past"]').trigger('click')
    await flushPromises()
    expect(status()).toBe('時間已過，本頁 1 件')
  })
})

describe('右側預覽（1280 以上）', () => {
  let details: Record<string, Record<string, unknown>> = {}
  let failure: ApiError | null = null
  async function openPreview(slot = futureSlot) {
    stubViewport(true)
    details = Object.fromEntries([['r1', '吳先生'], ['r2', '張小姐']].map(([id, parent_name]) => [id, visitCase({ id, parent_name, slot, slot_id: slot.id })]))
    failure = null
    mockGet({
      '/admin/visit-requests': () => Object.values(details),
      '/admin/visit-requests/view-counts': {},
      ...Object.assign({}, ...Object.keys(details).map((id) => ({
        [`/admin/visit-requests/${id}`]: () => { if (failure) throw failure; return details[id] },
        [`/admin/visit-requests/${id}/contact-notes`]: [],
      }))),
    })
    const { wrapper } = await mountRoutes('/visit-requests', VIEWS)
    await wrapper.findAll('a.visit-row__main')[0]!.trigger('click')
    await flushPromises()
    return wrapper
  }
  const panel = (wrapper: VueWrapper) => wrapper.get('aside.visit-preview')
  async function scrollTo(wrapper: VueWrapper, top: number) {
    panel(wrapper).element.scrollTop = top
    await panel(wrapper).trigger('scroll')
  }

  it('只用鍵盤：按 Esc 焦點回到清單上的那一列，面板不關', async () => {
    const wrapper = await openPreview()
    expect(document.activeElement).toBe(panel(wrapper).element)
    await panel(wrapper).trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(wrapper.findAll('a.visit-row__main')[0]!.element)
    expect(wrapper.find('aside.visit-preview').exists()).toBe(true)
  })

  // 清單只有兩三筆時頁面不夠長，捲不動，面板就只有清單旁邊那一小塊高（樣式見 .visit-split.is-previewing）。
  it('打開預覽時版面留出往下捲的空間；還沒選案件時不留', async () => {
    stubViewport(true)
    mockGet({ '/admin/visit-requests': [], '/admin/visit-requests/view-counts': {} })
    const empty = await mountRoutes('/visit-requests', VIEWS)
    expect(empty.wrapper.get('.visit-split').classes()).toEqual(['visit-split', 'has-preview'])
    const wrapper = await openPreview()
    expect(wrapper.get('.visit-split').classes()).toContain('is-previewing')
  })

  it('高度跟著位置算，但捲到清單最底、面板被往上推時不再加高：不然姓名會被推到頁首後面', async () => {
    const wrapper = await openPreview()
    const aside = panel(wrapper).element as HTMLElement
    aside.style.top = '80px' // 樣式裡黏住的位置（頁首下面 16px）；jsdom 不算 calc()
    let top = 264
    vi.spyOn(aside, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect)
    const heightAt = async (y: number) => {
      top = y
      window.dispatchEvent(new Event('scroll'))
      await flushPromises()
      return Number.parseFloat(aside.style.maxHeight)
    }
    expect(await heightAt(264)).toBe(window.innerHeight - 264 - 16)
    expect(await heightAt(80)).toBe(window.innerHeight - 80 - 16)
    expect(await heightAt(48)).toBe(window.innerHeight - 80 - 16)
  })

  it('往下捲過姓名之後，頂端固定一行寫這是哪一位、什麼時候來；捲回來就收掉', async () => {
    const wrapper = await openPreview()
    const who = panel(wrapper).get('.visit-preview__who')
    expect(who.classes()).not.toContain('is-shown')
    await scrollTo(wrapper, 300)
    expect(who.classes()).toContain('is-shown')
    expect(who.text()).toContain('吳先生')
    expect(who.text()).toMatch(/10\/0?1/)
    // 畫面上重複寫的一行，報讀軟體不用再唸一次。
    expect(who.attributes('aria-hidden')).toBe('true')
    await scrollTo(wrapper, 0)
    expect(who.classes()).not.toContain('is-shown')
  })

  it('標了到場：捲回頂端看新的狀態；只記一筆紀錄不捲走', async () => {
    const wrapper = await openPreview(pastSlot)
    mockPost({
      '/admin/visit-requests/r1/complete': () => { details.r1 = { ...details.r1, status: 'completed', version: 2 }; return {} },
      '/admin/visit-requests/r1/contact-notes': { id: 'n1', note: '家長說會晚到', created_at: '2026-12-22T02:00:00Z' },
    })
    await scrollTo(wrapper, 300)
    await panel(wrapper).get('textarea').setValue('家長說會晚到')
    await button(panel(wrapper), '新增紀錄')!.trigger('click')
    await flushPromises()
    expect(panel(wrapper).element.scrollTop).toBe(300)

    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    await button(panel(wrapper), '家長到了')!.trigger('click')
    await flushPromises()
    expect(panel(wrapper).element.scrollTop).toBe(0)
    expect(panel(wrapper).text()).toContain('已到場')
  })

  it('換下一筆時讀取失敗：面板裡可以重新載入，不必整頁重整', async () => {
    const wrapper = await openPreview()
    failure = new ApiError(500, null)
    await button(panel(wrapper), '下一筆')!.trigger('click')
    await flushPromises()
    expect(panel(wrapper).text()).toContain('無法讀取案件')
    failure = null
    await button(panel(wrapper), '重新載入')!.trigger('click')
    await flushPromises()
    expect(panel(wrapper).get('h2.detail__title').text()).toContain('張小姐')
  })

  it('輸入法選字時的 Esc 是取消選字，焦點不跳走', async () => {
    const wrapper = await openPreview()
    const note = panel(wrapper).get('textarea')
    ;(note.element as HTMLElement).focus()
    await note.trigger('keydown', { key: 'Escape', isComposing: true })
    expect(document.activeElement).toBe(note.element)
  })
})

describe('招生資料填過了就不再提醒「填招生資料」', () => {
  const arrived = (id: string, parent_name: string, admissions_filled: boolean | null) =>
    visitCase({ id, parent_name, status: 'completed', display_status: 'past', slot: pastSlot, slot_id: pastSlot.id, admissions_filled })
  const fillNames = (wrapper: VueWrapper) =>
    wrapper.findAll('.visit-row').filter((row) => button(row, '填招生資料')).map((row) => row.get('.visit-row__name b').text())
  const linked = (changes: Record<string, unknown> = {}) => admissionsVisit({ visit_request_id: VISIT_ID, has_visit_request: true, ...changes })

  // 三十筆已到場，每一筆都掛著同一顆鈕：分不出哪幾位的資料還沒補。
  it('案件列表：填過的列沒有按鈕；還沒填、還沒有招生訪視的才有', async () => {
    mockGet({ '/admin/visit-requests': [arrived('a', '林小姐', false), arrived('b', '王先生', true), arrived('c', '陳小姐', null)], '/admin/visit-requests/view-counts': {} })
    const { wrapper } = await mountRoutes('/visit-requests?group=arrived', VIEWS, { admissions: true })
    expect(fillNames(wrapper)).toEqual(['林小姐', '陳小姐'])
  })

  it('從列表填好存檔，那一列的按鈕當場收掉，不必重讀整份列表；只改了別的欄位、兩欄都還空著就留著', async () => {
    const get = mockGet({
      '/admin/visit-requests': [arrived(VISIT_ID, '林小姐', false)], '/admin/visit-requests/view-counts': {}, '/admin/admissions/records': [linked()],
    })
    const { wrapper } = await mountRoutes('/visit-requests?group=arrived', VIEWS, { admissions: true })
    const reads = pathsTo(get, '/admin/visit-requests?').length
    await button(wrapper.get('.visit-row'), '填招生資料')!.trigger('click')
    await flushPromises()
    const dialog = wrapper.findAllComponents(RecordDialog).find((item) => item.props('modelValue'))!
    dialog.vm.$emit('saved', linked({ english_name: 'Ann' }))
    await flushPromises()
    expect(fillNames(wrapper)).toEqual(['林小姐'])
    dialog.vm.$emit('saved', linked({ tour_guide_name: '林老師' }))
    await flushPromises()
    expect(fillNames(wrapper)).toEqual([])
    expect(pathsTo(get, '/admin/visit-requests?')).toHaveLength(reads)
  })

  it.each([
    ['帶參觀老師', { tour_guide_name: '林老師' }],
    ['來源分類', { source_category: 'referral' }],
  ])('案件頁：填過%s，頁首改成淺色的「修改招生資料」；打開的是同一張表單', async (_field, changes) => {
    const done = arrived(VISIT_ID, '林小姐', true)
    mockGet({ ...caseRoutes(done), '/admin/admissions/records': [linked(changes)], '/admin/admissions/records/v-1': [] })
    const { wrapper } = await mountRoutes(`/visit-requests/${VISIT_ID}`, VIEWS, { admissions: true })
    const actions = wrapper.get('.case-hero__actions')
    expect(button(actions, '填招生資料')).toBeUndefined()
    const edit = button(actions, '修改招生資料')!
    expect(edit.classes()).not.toContain('el-button--primary')
    await edit.trigger('click')
    await flushPromises()
    expect(wrapper.findAllComponents(RecordDialog).some((item) => item.props('modelValue'))).toBe(true)
  })

  it('在右側預覽裡填好存檔：清單上那一列也跟著收掉', async () => {
    stubViewport(true)
    let row = arrived(VISIT_ID, '林小姐', false)
    mockGet({ '/admin/visit-requests': () => [row], '/admin/visit-requests/view-counts': {}, ...caseRoutes(row), '/admin/admissions/records': [linked()], '/admin/admissions/records/v-1': [] })
    const { wrapper } = await mountRoutes('/visit-requests?group=arrived', VIEWS, { admissions: true })
    await wrapper.get('a.visit-row__main').trigger('click')
    await flushPromises()
    await button(wrapper.get('aside.visit-preview'), '填招生資料')!.trigger('click')
    await flushPromises()
    row = arrived(VISIT_ID, '林小姐', true)
    wrapper.findAllComponents(RecordDialog).find((item) => item.props('modelValue'))!.vm.$emit('saved', linked({ tour_guide_name: '林老師' }))
    await flushPromises()
    expect(button(wrapper.get('aside.visit-preview'), '修改招生資料')).toBeDefined()
    expect(fillNames(wrapper)).toEqual([])
  })

  it('案件頁：還沒填的是頁上唯一的實心主鈕', async () => {
    mockGet({ ...caseRoutes(arrived(VISIT_ID, '林小姐', false)), '/admin/admissions/records': [linked()], '/admin/admissions/records/v-1': [] })
    const { wrapper } = await mountRoutes(`/visit-requests/${VISIT_ID}`, VIEWS, { admissions: true })
    const fill = button(wrapper.get('.case-hero__actions'), '填招生資料')!
    expect(fill.classes()).toContain('el-button--primary')
    expect(fill.classes()).not.toContain('is-plain')
  })
})
