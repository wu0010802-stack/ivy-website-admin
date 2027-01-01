// 2027-01-01 稽核修正：切換預約方式的說明與開放前提醒、假日匯入年份、電話格式、全形搜尋、LINE 不一致、
// 取消方、取消休假的去電名單、補登沒有場次時的指引、整站還原與政策初稿的文字。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus, { ElMessage, ElMessageBox } from 'element-plus'
import BookingSettingsView from '../views/BookingSettingsView.vue'
import PublishHistoryView from '../views/PublishHistoryView.vue'
import CampusProfileView from '../views/CampusProfileView.vue'
import DayPanel from '../components/sessions/DayPanel.vue'
import HolidayImportDialog from '../components/sessions/HolidayImportDialog.vue'
import WeeklySessionsCard from '../components/sessions/WeeklySessionsCard.vue'
import ManualVisitDialog from '../components/ManualVisitDialog.vue'
import ParentAccessLinkPanel from '../components/ParentAccessLinkPanel.vue'
import VisitDetailView from '../views/VisitDetailView.vue'
import { api, ApiError } from '../api/client'
import { normalizePhoneInput } from '../api/visitDetails'
import { searchTerm } from '../api/visitListQuery'
import { peopleSearchTerm } from '../composables/usePeopleSearch'
import { privacyPolicyDraft } from '../composables/privacyPolicyDraft'
import { useAuthStore } from '../stores/auth'
import { contactPhoneError, normalizeContactPhone } from '../utils/contactPhone'
import { testUser } from './fixtures'
import { VISIT_ID, caseRoutes, mountRoutes, pastSlot, visitCase } from './visitCaseKit'

const wrappers: VueWrapper[] = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-01T10:00:00+08:00'))
})
afterEach(() => {
  ElMessageBox.close()
  wrappers.forEach(w => w.unmount())
  wrappers.length = 0
  ElMessage.closeAll()
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

type Routes = Record<string, unknown>
// 最長的開頭相符；值是函式就呼叫（可丟錯）。
function mockGet(routes: Routes) {
  return vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
    const key = Object.keys(routes).filter(k => path.startsWith(k)).sort((a, b) => b.length - a.length)[0]
    const value = key ? routes[key] : []
    return (typeof value === 'function' ? value() : value) as never
  })
}

async function mountIt(component: unknown, options: { props?: Record<string, unknown>; path?: string; role?: 'super_admin' | 'campus_admin' | 'reception'; admissions?: boolean } = {}) {
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.user = testUser(options.role ?? 'super_admin', { campus_keys: options.role && options.role !== 'super_admin' ? ['renwu'] : [] })
  if (options.admissions) auth.features = { ...auth.features, admissions: true }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push(options.path ?? '/')
  await router.isReady()
  const wrapper = mount(component as never, {
    props: options.props,
    attachTo: document.body,
    global: { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } },
  } as never) as VueWrapper
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}
const byText = (wrapper: VueWrapper, text: string) => wrapper.findAll('button').find(b => b.text() === text)!
const box = () => document.body.querySelector<HTMLElement>('.el-message-box')
const boxButton = (text: string) => [...box()!.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === text)!
const settle = async () => { await flushPromises(); await new Promise(resolve => setTimeout(resolve, 20)); await flushPromises() }

const config = (changes: Record<string, unknown> = {}) => ({
  campus_key: 'renwu', version: 4, mode: 'paused', line_url: null, phone: null, external_url: null,
  message: '線上預約即將開放，歡迎來電洽詢。', parent_change_deadline_hours: 24, parent_email_enabled: true, ...changes,
})
const readiness = (changes: Record<string, unknown> = {}) => ({
  campus_key: 'renwu', current_mode: 'paused', blockers: { slots: [], line: [], phone: [], external: [], paused: [] },
  impact: { open_requests: 0, upcoming_confirmed: 0, past_confirmed: 0, bookable_slots: 4, weekly_rules: 2 }, ...changes,
})
const gaps = { date_from: '2027-01-01', date_to: '2027-03-02', unset: [{ date: '2027-02-06', name: '春節' }], years_not_imported: [2027] }
const headStaff = { email: 'boss@example.com', display_name: '總部', all_campuses: true }
const campusStaff = { email: 'desk@example.com', display_name: null, all_campuses: false }

describe('各校預約方式：切換時的說明（#4）', () => {
  const open = async (saved: Record<string, unknown>, ready = readiness()) => {
    mockGet({ '/admin/booking-config/renwu': saved, '/admin/booking-config/renwu/readiness': ready, '/admin/campuses/': { key: 'renwu', active: true } })
    const patch = vi.spyOn(api, 'patch').mockImplementation(async (_path, body) => ({ ...saved, ...(body as object), version: 5 }) as never)
    const wrapper = await mountIt(BookingSettingsView, { path: '/booking?campus=renwu' })
    const pick = async (mode: string) => { await wrapper.get(`input[type="radio"][value="${mode}"]`).setValue(true); await flushPromises() }
    const message = () => wrapper.get<HTMLTextAreaElement>('textarea').element.value
    return { wrapper, patch, pick, message }
  }

  it('暫停改成自選場次：沒改過的說明清掉，確認框寫出會拿掉哪一句，送出空的', async () => {
    const { wrapper, patch, pick, message } = await open(config())
    await pick('slots')
    expect(message()).toBe('')
    expect(wrapper.text()).toContain('原本的說明「線上預約即將開放，歡迎來電洽詢。」')
    await byText(wrapper, '儲存並套用到官網').trigger('click')
    await settle()
    expect(box()!.textContent).toContain('官網目前的說明「線上預約即將開放，歡迎來電洽詢。」會一併拿掉')
    boxButton('切換預約方式').click()
    await settle()
    expect(patch.mock.calls[0]![1]).toMatchObject({ mode: 'slots', message: null })
  })

  it('自選場次改成暫停：清掉並要求重寫；選回原本的方式就放回來', async () => {
    const { wrapper, pick, message } = await open(config({ mode: 'slots', message: '請由側門進入。' }))
    await pick('paused')
    expect(message()).toBe('')
    expect(wrapper.get('.blocked-reasons').text()).toContain('暫停說明')
    expect(byText(wrapper, '儲存並套用到官網').attributes('disabled')).toBeDefined()
    await wrapper.get('textarea').setValue('請由側門進入。')
    expect(byText(wrapper, '儲存並套用到官網').attributes('disabled')).toBeDefined()
    await wrapper.get('textarea').setValue('')
    await pick('slots')
    expect(message()).toBe('請由側門進入。')
    expect(byText(wrapper, '儲存並套用到官網').attributes('disabled')).toBeDefined()
  })

  it('自己改過的說明照樣送出；電話與暫停互換不動說明', async () => {
    const { wrapper, patch, pick, message } = await open(config())
    await pick('phone')
    expect(message()).toBe('線上預約即將開放，歡迎來電洽詢。')
    await wrapper.get('textarea').setValue('請由側門進入。')
    await pick('slots')
    expect(message()).toBe('請由側門進入。')
    await byText(wrapper, '儲存並套用到官網').trigger('click')
    await settle()
    expect(box()!.textContent).not.toContain('會一併拿掉')
    boxButton('切換預約方式').click()
    await settle()
    expect(patch.mock.calls[0]![1]).toMatchObject({ mode: 'slots', message: '請由側門進入。' })
  })
})

describe('開放線上預約前的提醒（#32 #75）', () => {
  it('各校預約方式：列出沒設休假的國定假日與沒匯入的年度、沒有該校人員時警示；按匯入就打開對話框、不切換', async () => {
    mockGet({
      '/admin/booking-config/renwu': config(),
      '/admin/booking-config/renwu/readiness': readiness({ holidays: gaps, notify_recipients: [headStaff] }),
      '/admin/campuses/': { key: 'renwu', active: true },
    })
    const patch = vi.spyOn(api, 'patch')
    const wrapper = await mountIt(BookingSettingsView, { path: '/booking?campus=renwu' })
    await wrapper.get('input[type="radio"][value="slots"]').setValue(true)
    await flushPromises()
    await byText(wrapper, '儲存並套用到官網').trigger('click')
    await settle()
    const text = box()!.textContent!
    expect(text).toContain('2027/03/02 以前還沒設成休假的國定假日：2027/02/06（週六）春節')
    expect(text).toContain('還沒匯入 2027 年的國定假日')
    expect(text).toContain('這一校還沒有自己的人員帳號')
    expect(text).toContain('總部（boss@example.com）')
    boxButton('匯入國定假日').click()
    await settle()
    expect(patch).not.toHaveBeenCalled()
    expect(document.body.querySelector('.holiday-dialog')).not.toBeNull()
  })

  it('參觀場次：同樣提醒，按匯入交給頁面打開對話框、先不存', async () => {
    mockGet({
      '/admin/visit-schedule/renwu': { campus_key: 'renwu', min_lead_hours: 24, max_advance_days: 60, rules: [], version: 1 },
      '/admin/booking-config/renwu': config(),
      '/admin/booking-config/renwu/readiness': readiness({ holidays: gaps, notify_recipients: [headStaff, campusStaff] }),
    })
    const put = vi.spyOn(api, 'put')
    const wrapper = await mountIt(WeeklySessionsCard, { props: { campusKey: 'renwu', canManage: true, canConfigureBooking: true }, role: 'campus_admin' })
    await byText(wrapper, '套用常用場次').trigger('click')
    await byText(wrapper, '儲存並開放線上預約').trigger('click')
    await settle()
    const text = box()!.textContent!
    expect(text).toContain('會一併拿掉')
    expect(text).toContain('2027/02/06（週六）春節')
    expect(text).toContain('新預約的通知信會寄給：總部（boss@example.com）、desk@example.com。')
    expect(text).not.toContain('還沒有自己的人員帳號')
    boxButton('匯入國定假日').click()
    await settle()
    expect(wrapper.emitted('import-holidays')).toHaveLength(1)
    expect(put).not.toHaveBeenCalled()
  })

  it('假日都設好、改成別種方式時不多寫', async () => {
    mockGet({
      '/admin/booking-config/renwu': config({ phone: '07-375-7081' }),
      '/admin/booking-config/renwu/readiness': readiness({ holidays: gaps, notify_recipients: [headStaff] }),
      '/admin/campuses/': { key: 'renwu', active: true },
    })
    const wrapper = await mountIt(BookingSettingsView, { path: '/booking?campus=renwu' })
    await wrapper.get('input[type="radio"][value="phone"]').setValue(true)
    await flushPromises()
    await byText(wrapper, '儲存並套用到官網').trigger('click')
    await settle()
    expect(box()!.textContent).not.toContain('國定假日')
    expect(box()!.textContent).not.toContain('通知信')
  })
})

describe('匯入國定假日預設哪一年（#75）', () => {
  const yearSent = async (now: string, notImported: number[] | null) => {
    vi.setSystemTime(new Date(now))
    mockGet({ '/admin/booking-config/renwu/readiness': notImported ? readiness({ holidays: { ...gaps, years_not_imported: notImported } }) : () => { throw new Error('offline') } })
    const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError(404, { code: 'HOLIDAY_YEAR_NOT_PUBLISHED', message: '政府資料開放平台還沒有這一年的辦公日曆' }))
    await mountIt(HolidayImportDialog, { props: { modelValue: true, campusKeys: ['renwu'], defaultCampus: 'renwu' } })
    document.body.querySelector<HTMLButtonElement>('[data-test="holiday-fetch"]')!.click()
    await settle()
    return (post.mock.calls[0]![1] as { year: number }).year
  }
  it('上半年選今年', async () => { expect(await yearSent('2027-01-01T10:00:00+08:00', [2027])).toBe(2027) })
  it('下半年選明年，查無資料時提示改選今年', async () => {
    expect(await yearSent('2027-10-01T10:00:00+08:00', null)).toBe(2028)
    expect(document.body.textContent).toContain('要匯入今年的，請把上面的年份改選 2027 年')
  })
  it('下半年但今年還沒匯入過：選今年', async () => { expect(await yearSent('2027-10-01T10:00:00+08:00', [2027])).toBe(2027) })
})

describe('電話格式（#41）與手機正規化', () => {
  it.each([
    ['07-375-7081', '07-375-7081'],
    ['０７－３７５－７０８１', '07-375-7081'],
    ['07-375-7081分機12', '07-375-7081 轉 12'],
    ['07-375-7081 #12', '07-375-7081 轉 12'],
    ['0912 345 678', '0912 345 678'],
    ['+886 7 375 7081', '+886 7 375 7081'],
    ['請洽園所', null],
    ['375-7081', null],
    ['07-375-7081、07-375-7082', null],
    ['+886 07 375 7081', null],
  ])('%s', (input, expected) => { expect(normalizeContactPhone(input)).toBe(expected) })

  it('空白與沒改到的舊號碼不擋', () => {
    expect(contactPhoneError('')).toBe('')
    expect(contactPhoneError('請洽園所', '請洽園所')).toBe('')
    expect(contactPhoneError('請洽園所', '07-375-7081')).toContain('含區碼')
  })

  it('預約方式的洽詢電話：格式不對不能存；存好後顯示後端整理過的號碼', async () => {
    const saved = config({ mode: 'phone', phone: '07-375-7081', message: null })
    mockGet({ '/admin/booking-config/renwu': saved, '/admin/booking-config/renwu/readiness': readiness(), '/admin/campuses/': { key: 'renwu', active: true } })
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({ ...saved, phone: '07-375-7081 轉 12', version: 5 } as never)
    const wrapper = await mountIt(BookingSettingsView, { path: '/booking?campus=renwu' })
    const phone = wrapper.get<HTMLInputElement>('input[placeholder="07-000-0000"]')
    await phone.setValue('請洽園所')
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(wrapper.text()).toContain('請填含區碼的電話')
    expect(byText(wrapper, '儲存並套用到官網').attributes('disabled')).toBeDefined()
    await phone.setValue('07-375-7081 分機 12')
    await byText(wrapper, '儲存並套用到官網').trigger('click')
    await settle()
    expect(patch).toHaveBeenCalledOnce()
    expect(phone.element.value).toBe('07-375-7081 轉 12')
    expect(wrapper.text()).not.toContain('有未儲存的修改')
  })

  it.each(['+886 912-345-678', '00886912345678', '8860912345678', '(0912)345.678', '＋８８６９１２３４５６７８', '\u202A0912345678\u202C'])('家長手機 %s 換成 09 開頭', (raw) => {
    expect(normalizePhoneInput(raw)).toBe('0912345678')
  })
})

describe('後台搜尋認得全形電話（#44）', () => {
  it('案件搜尋與側欄找人都轉半形；姓名照原字', () => {
    expect(searchTerm('０９５５－００１－１０３')).toBe('0955001103')
    expect(searchTerm('＋８８６ ９５５００１１０３')).toBe('0955001103')
    expect(peopleSearchTerm('０９５５０００８８１')).toBe('0955000881')
    expect(searchTerm('ＡＢＣ媽媽')).toBe('ＡＢＣ媽媽')
  })
})

describe('兩處 LINE 不同時提醒（#70）', () => {
  const item = (line: string) => ({ id: 'i', kind: 'campus_profile', campus_key: 'renwu', latest_version: 1, current_published_revision_id: 'r1', latest_revision: { id: 'r1', version: 1, payload: { name: '仁武校', district: '仁武區', address: 'x', phone: '07-375-7081', line, facebook: '', map_url: '', instagram: '', youtube: '' }, created_at: '2027-01-01T00:00:00Z' } })

  it('預約方式（LINE）：和五校介紹不同就提醒，同一個（只差斜線）不提醒', async () => {
    mockGet({
      '/admin/booking-config/renwu': config({ mode: 'line', line_url: 'https://lin.ee/old', message: null }),
      '/admin/booking-config/renwu/readiness': readiness(),
      '/admin/campuses/': { key: 'renwu', active: true },
      '/admin/content-items/campus_profile': item('https://lin.ee/new'),
    })
    const wrapper = await mountIt(BookingSettingsView, { path: '/booking?campus=renwu' })
    expect(wrapper.get('.line-mismatch').text()).toContain('https://lin.ee/new')
    await wrapper.get('input[placeholder="https://lin.ee/…"]').setValue('https://LIN.ee/new/')
    expect(wrapper.find('.line-mismatch').exists()).toBe(false)
  })

  it('五校介紹：還不是 LINE 預約時也先提醒；參觀專線格式不對寫在欄位下', async () => {
    mockGet({
      '/admin/content-items/campus_profile': item('https://lin.ee/new'),
      '/admin/booking-config/renwu': config({ mode: 'phone', line_url: 'https://lin.ee/old' }),
    })
    const wrapper = await mountIt(CampusProfileView, { path: '/content/campus-profile?campus=renwu', role: 'campus_admin' })
    expect(wrapper.get('.line-mismatch').text()).toContain('https://lin.ee/old')
    expect(wrapper.get('.line-mismatch').text()).toContain('改成用 LINE 預約時會同時出現兩個')
    await wrapper.get('input[placeholder="07-000-0000"]').setValue('請洽園所')
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(wrapper.text()).toContain('請填含區碼的電話')
  })
})

describe('家長管理連結的說明依預約方式（#5）', () => {
  const panel = (canReschedule: boolean | null) => mountIt(ParentAccessLinkPanel, { props: { visitId: 'v', accessLink: null, canHandle: true, status: 'confirmed', email: null, deadlineHours: 24, canReschedule } })
  it('不是自選場次：只說可以改資料與取消，改時間請來電', async () => {
    const text = (await panel(false)).text()
    expect(text).toContain('家長可以用這條連結修改資料或取消')
    expect(text).toContain('要改時間請家長來電')
  })
  it('自選場次或讀不到：照舊', async () => {
    expect((await panel(true)).text()).toContain('改場次、修改資料或取消')
    expect((await panel(null)).text()).toContain('改場次、修改資料或取消')
  })
})

describe('取消預約：家長要求或園方取消（#85）', () => {
  const openCase = async (extra: Record<string, unknown> = {}, mode = 'phone') => {
    mockGet({ ...caseRoutes(visitCase(extra)), '/admin/booking-config/yihua': { mode, parent_email_enabled: true } })
    const post = vi.spyOn(api, 'post').mockResolvedValue({} as never)
    const { wrapper } = await mountRoutes(`/visit-requests/${VISIT_ID}`, { detail: VisitDetailView })
    return { wrapper, post, sent: () => post.mock.calls.filter(c => String(c[0]).endsWith('/cancel')) }
  }
  const radio = (text: string) => [...box()!.querySelectorAll<HTMLElement>('.el-radio')].find(r => r.textContent?.includes(text))!.querySelector('input')!

  it('沒選不能送出；選家長要求就帶 requested_by_parent', async () => {
    const { wrapper, sent } = await openCase()
    // 該校是電話預約：連結說明跟著改。
    expect(wrapper.text()).toContain('要改時間請家長來電')
    await byText(wrapper, '取消預約').trigger('click')
    await settle()
    boxButton('取消預約').click()
    await settle()
    expect(sent()).toHaveLength(0)
    expect(box()!.textContent).toContain('請選是家長要求還是園方取消')
    radio('家長要求取消').click()
    await settle()
    expect(box()!.textContent).not.toContain('請選是家長要求還是園方取消')
    boxButton('取消預約').click()
    await settle()
    expect(sent()[0]![1]).toEqual({ reason: null, requested_by_parent: true })
  })

  it('園方取消；已經過了參觀時間就說明不會寄信', async () => {
    const { wrapper, sent } = await openCase({ slot: pastSlot, slot_id: pastSlot.id, display_status: 'past' })
    await byText(wrapper, '取消預約').trigger('click')
    await settle()
    expect(box()!.textContent).toContain('參觀時間已過，不會寄信給家長')
    expect(box()!.textContent).not.toContain('會寄信通知家長')
    radio('園方取消').click()
    await settle()
    boxButton('取消預約').click()
    await settle()
    expect(sent()[0]![1]).toEqual({ reason: null, requested_by_parent: false })
  })
})

describe('取消休假：列出已收到停課通知的家長（#86）', () => {
  const notified = [{ id: 'v1', parent_name: '林小姐', phone: '0955000123', slot_date: '2027-01-07', start_time: '10:00:00', end_time: '11:00:00' }]
  const props = { day: '2027-01-07', campusKey: 'renwu', slots: [], holiday: { id: 'e1', reason: '颱風' }, canManage: true }

  it('確認框列出時間、稱呼與電話；取消後名單留在面板，換天就收掉', async () => {
    mockGet({ '/admin/visit-schedule/renwu/exceptions/e1/notified-visits': notified })
    vi.spyOn(api, 'delete').mockResolvedValue({ reopened_slots: 1, created_slots: 0, notified_visits: notified } as never)
    const wrapper = await mountIt(DayPanel, { props })
    await byText(wrapper, '取消休假').trigger('click')
    await settle()
    expect(box()!.textContent).toContain('這 1 組家長已收到停課通知')
    expect(box()!.textContent).toContain('10:00 林小姐')
    expect(box()!.querySelector('a[href="tel:0955000123"]')).not.toBeNull()
    boxButton('取消休假').click()
    await settle()
    await wrapper.setProps({ holiday: null })
    expect(wrapper.get('[data-test="day-call-list"]').text()).toContain('林小姐')
    await wrapper.setProps({ day: '2027-01-08' })
    expect(wrapper.find('[data-test="day-call-list"]').exists()).toBe(false)
  })

  it('讀不到名單就說讀不到，不當成沒有', async () => {
    mockGet({ '/admin/visit-schedule/renwu/exceptions': () => { throw new ApiError(500, null) } })
    const wrapper = await mountIt(DayPanel, { props })
    await byText(wrapper, '取消休假').trigger('click')
    await settle()
    expect(box()!.textContent).toContain('讀不到哪些家長已收到停課通知')
  })
})

describe('補登時沒有場次（#93）', () => {
  const openDialog = (role: 'campus_admin' | 'reception') => {
    mockGet({ '/admin/slots': [], '/admin/booking-config/renwu': config({ mode: 'phone' }) })
    return mountIt(ManualVisitDialog, { props: { modelValue: true, campusKeys: ['renwu'], defaultCampus: 'renwu' }, role, admissions: true })
  }
  it('能開場次的人去開；家長已經來過的指到招生入學', async () => {
    await openDialog('campus_admin')
    const text = document.body.textContent!
    expect(text).toContain('請先到「參觀場次」開放場次')
    expect(text).toContain('家長已經來參觀過的')
    expect(document.body.querySelector('.manual-dialog a[href="/admissions"]')).not.toBeNull()
  })
  it('櫃台沒有開場次的權限：請校區管理者開放', async () => {
    await openDialog('reception')
    expect(document.body.textContent).toContain('請校區管理者到「參觀場次」開放場次')
  })
})

describe('隱私權政策初稿和實際行為一致（#9 #10 #67）', () => {
  const body = (n: number) => privacyPolicyDraft().sections.find(s => s.heading.startsWith(`${n}.`))!.body
  it('得知管道六項、Email 選填、通知帶稱呼、LINE、總管理者', () => {
    for (const option of ['親友介紹', '哥哥姊姊讀過或正在讀', '住附近或路過看到', '傳單或 DM', '網路上看到', '其他']) expect(body(2)).toContain(option)
    expect(body(2)).toContain('Email（選填')
    expect(body(3)).toContain('訊息只寫您的稱呼')
    expect(body(3)).not.toContain('訊息也不含您或孩子的個人資料')
    expect(body(6)).toMatch(/^- LINE：/m)
    expect(body(6)).toContain('總管理者')
  })
  it('匿名代號、廣告點擊 cookie、表單草稿、麥克風', () => {
    expect(body(4)).toContain('隨機代號')
    expect(body(4)).toContain('90 天後刪除')
    expect(body(4)).toContain('不錄音、不保存，也不會傳送出去')
    for (const name of ['ivy_src', 'ivy_campus', '__Host-ivy_visit_remember', 'ivy_reported_leads', '_gcl_', '_fbc', '__o']) expect(body(5)).toContain(name)
    expect(body(5)).toContain('預約表單填到一半的內容')
  })
})

describe('給園方看的說明文字', () => {
  const source = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8')
  it('活動代碼分貼文與付費廣告兩行，廣告帶 utm_medium=paid（#72）', () => {
    const panel = source('components/ContentInterestPanel.vue')
    expect(panel).toContain('一般貼文：<code>?utm_source=facebook&amp;utm_campaign=open-day-1122</code>')
    expect(panel).toContain('付費廣告：<code>?utm_source=facebook&amp;utm_medium=paid&amp;utm_campaign=open-day-1122</code>')
  })
  it('說明裡的長網址可以換行，手機上不撐寬整張卡（#72）', () => {
    expect(source('components/analytics/AnalyticsExplainer.vue')).toMatch(/:deep\(p\) \{[^}]*overflow-wrap: anywhere/)
  })
  it('最新消息開關寫明主選單要另外加入（#117）', () => {
    expect(source('views/SiteMetaView.vue')).toContain('打開後主選單不會自動多出「最新消息」')
  })

  const release = (id: string, kind: string, current = false) => ({
    id, kind: 'publish', note: null, created_at: '2026-12-20T02:00:00Z', created_by: null, created_by_name: null, is_current: current,
    restorable: true, restored_from: null, item_count: 1,
    changes: [{ content_item_id: 'i1', kind, campus_key: 'renwu', revision_id: `r-${id}`, revision_version: current ? 2 : 1, previous_revision_version: current ? 1 : null }],
  })
  it.each([['campus_profile', true], ['campus_news', false]])('整站還原的確認框：%s 換回舊版時%s提洽詢電話（#42）', async (kind, mentions) => {
    mockGet({ '/admin/releases': { items: [release('now', kind, true), release('old', kind)], next_before: null } })
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel')
    const wrapper = await mountIt(PublishHistoryView, { path: '/releases' })
    await wrapper.findAll('button').filter(b => b.text() === '整站還原到這次').at(-1)!.trigger('click')
    await flushPromises()
    const text = String(confirm.mock.calls[0]![0])
    expect(text).not.toContain('預約設定')
    expect(text.includes('洽詢電話會一起換回')).toBe(mentions)
  })
})
