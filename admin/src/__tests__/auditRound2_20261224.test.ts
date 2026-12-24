// 2026-12-24 全站稽核第二輪（後台操作與內容編輯）的回歸測試，每段對應一條發現。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, ApiError } from '../api/client'
import { apiErrorMessage } from '../api/errors'
import { normalizePhoneInput, phoneError } from '../api/visitDetails'
import { hasUnsavedChanges } from '../composables/useUnsavedChanges'
import { LENGTH_HINTS } from '../composables/contentHints'
import { uploadErrorMessage } from '../composables/mediaUpload'
import { useOpenRequestsStore } from '../stores/openRequests'
import ErrorReportsPanel from '../components/ErrorReportsPanel.vue'
import ManualVisitDialog from '../components/ManualVisitDialog.vue'
import ContactLogDialog from '../components/admissions/ContactLogDialog.vue'
import FollowUpDialog from '../components/admissions/FollowUpDialog.vue'
import AboutPageView from '../views/AboutPageView.vue'
import AuditView from '../views/AuditView.vue'
import CampusProfileView from '../views/CampusProfileView.vue'
import CampusTourView from '../views/CampusTourView.vue'
import PoliciesView from '../views/PoliciesView.vue'
import PublishHistoryView from '../views/PublishHistoryView.vue'
import VisitCalendarView from '../views/VisitCalendarView.vue'
import VisitDetailView from '../views/VisitDetailView.vue'
import VisitRequestsView from '../views/VisitRequestsView.vue'
import '../components/admissions/RecordDialog.vue'
import { button, cleanup, deferred, mockGet, mountWith, pathsTo } from './admissionsTestKit'
import { caseRoutes, mountRoutes, visitCase, VISIT_ID } from './visitCaseKit'

beforeEach(() => { Element.prototype.scrollIntoView = () => {} })
afterEach(() => {
  ElMessage.closeAll()
  cleanup()
  vi.unstubAllGlobals()
})

const bodyButton = (text: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
async function type(selector: string, value: string) {
  const input = document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}
const contentItem = (kind: string, payload: unknown, changes: Record<string, unknown> = {}) => ({
  id: 'item', kind, campus_key: null, latest_version: 1, current_published_revision_id: 'rev-1',
  latest_revision: { id: 'rev-1', version: 1, created_at: '2026-12-24T00:00:00Z', payload, review_status: 'draft', review_note: null }, ...changes,
})

describe('內容編輯', () => {
  const about = { hero_title: '大標', outro_title: '舊的結尾', outro_text: '舊的說明' }

  it('BUG-052：不列官網已經拿掉的「結尾：五所校園」，存檔時舊值照原樣送回', async () => {
    mockGet({ '/admin/content-items/about_page/schedules': [], '/admin/content-items/about_page': contentItem('about_page', about) })
    const post = vi.spyOn(api, 'post').mockResolvedValue(contentItem('about_page', about) as never)
    const { wrapper } = await mountWith(AboutPageView)
    expect(wrapper.text()).not.toContain('五所校園的標題')
    expect(wrapper.text()).not.toContain('結尾：五所校園')
    await wrapper.findAll('.el-form-item').find((i) => i.text().startsWith('首屏大標'))!.get('textarea, input').setValue('新的大標')
    await button(wrapper, '儲存草稿')!.trigger('click')
    await flushPromises()
    expect(post.mock.calls[0]![1]).toMatchObject({ payload: { hero_title: '新的大標', outro_title: '舊的結尾', outro_text: '舊的說明' } })
  })

  it('BUG-053：校園探索不列場景說明、舊值保留；照實寫會裁切，並用素材的焦點示範', async () => {
    const image = '11111111-2222-4333-8444-555555555555'
    const scenes = [{ key: 'a', name: '大廳', image, intro: '舊的說明' }, { key: 'b', name: '操場', image: 'campus', intro: '' }]
    mockGet({
      '/admin/content-items/campus_tour/schedules': [],
      '/admin/content-items/campus_tour': contentItem('campus_tour', { scenes }, { campus_key: 'yihua' }),
      [`/admin/media/${image}`]: { id: image, kind: 'image', crop_focus_x: 0.2, crop_focus_y: 0.6 },
    })
    const post = vi.spyOn(api, 'post').mockResolvedValue(contentItem('campus_tour', { scenes }, { campus_key: 'yihua' }) as never)
    const { wrapper } = await mountWith(CampusTourView, { path: '/content/campus-tour?campus=yihua' })
    expect(wrapper.text()).not.toContain('場景說明')
    expect(wrapper.text()).not.toContain('不裁切')
    const crop = wrapper.get<HTMLImageElement>('.tour__crops img')
    expect(crop.attributes('style')).toMatch(/object-position: 20% 60%/)
    await wrapper.get('.tour__name input').setValue('新大廳')
    await button(wrapper, '儲存草稿')!.trigger('click')
    await flushPromises()
    expect(post.mock.calls[0]![1]).toMatchObject({ payload: { scenes: [{ name: '新大廳', intro: '舊的說明' }, {}] } })
  })

  it('BUG-054：存檔被擋後按「放棄修改」，錯誤清單與提示一起收掉', async () => {
    mockGet({ '/admin/content-items/about_page/schedules': [], '/admin/content-items/about_page': contentItem('about_page', about) })
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(422, [{ loc: ['hero_title'], msg: 'Value error, 首屏大標不可空白', type: 'value_error' }]))
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    const close = vi.fn()
    vi.spyOn(ElMessage, 'error').mockReturnValue({ close } as never)
    const { wrapper } = await mountWith(AboutPageView)
    await wrapper.findAll('.el-form-item').find((i) => i.text().startsWith('首屏大標'))!.get('textarea, input').setValue('')
    await button(wrapper, '儲存草稿')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('存檔沒有成功')
    await button(wrapper, '放棄修改')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('存檔沒有成功')
    expect(close).toHaveBeenCalled()
  })

  it('BUG-090：讀不到排程要講出來，可以重新讀取', async () => {
    let fail = true
    mockGet({
      '/admin/content-items/about_page/schedules': () => {
        if (fail) throw new ApiError(502, {}, false)
        return [{ id: 'j', revision_id: 'rev-1', revision_version: 1, publish_at: '2099-12-26T02:00:00Z', status: 'scheduled', error: null, finished_at: null }]
      },
      '/admin/content-items/about_page': contentItem('about_page', about),
    })
    const { wrapper } = await mountWith(AboutPageView)
    expect(wrapper.get('.editor__schedules').text()).toContain('讀不到這份內容的排程')
    fail = false
    await button(wrapper, '重新讀取')!.trigger('click')
    await flushPromises()
    expect(wrapper.get('.editor__schedules').text()).toContain('已排定')
    expect(wrapper.get('.editor__schedules').text()).not.toContain('讀不到')
  })

  it('BUG-087：行政區空白時和地址、參觀專線一樣提醒發布前要填，草稿照常能存', async () => {
    const profile = { name: '義華校', district: '', address: '高雄市', phone: '07-000-0000', facebook: '', line: '' }
    mockGet({ '/admin/content-items/campus_profile/schedules': [], '/admin/content-items/campus_profile': contentItem('campus_profile', profile, { campus_key: 'yihua' }) })
    const post = vi.spyOn(api, 'post').mockResolvedValue(contentItem('campus_profile', profile, { campus_key: 'yihua' }) as never)
    const { wrapper } = await mountWith(CampusProfileView, { path: '/content/campus-profile?campus=yihua' })
    const district = wrapper.findAllComponents({ name: 'ElFormItem' }).find((i) => i.props('label') === '行政區')!
    expect(district.props()).toMatchObject({ required: true, error: '官網會顯示空白，發布前要填' })
    await wrapper.findAll('.el-form-item').find((i) => i.text().startsWith('地址'))!.get('input').setValue('高雄市三民區')
    await button(wrapper, '儲存草稿')!.trigger('click')
    await flushPromises()
    expect(post.mock.calls[0]![0]).toContain('/campus_profile/revisions')
  })

  it('BUG-082：預約按鈕的建議字數是手機頁首放得下的 4 個字', () => {
    expect(LENGTH_HINTS.bookingCta.max).toBe(4)
  })
})

describe('錯誤訊息', () => {
  it('BUG-056：pydantic 的英文一律換成中文，後端自己寫的中文照原樣', () => {
    const message = (loc: unknown[], msg: string, type_: string) => apiErrorMessage(new ApiError(422, [{ loc, msg, type: type_ }]), '失敗')
    expect(message(['body', 'email'], 'value is not a valid email address: The part after the @-sign is not valid.', 'value_error')).toBe('請輸入正確的 Email')
    expect(message(['body', 'cancelled_days'], 'Input should be a valid integer', 'int_type')).toBe('要填數字')
    expect(message(['body', 'target'], 'Input should be less than or equal to 9999', 'less_than_equal')).toBe('不能大於 9999')
    expect(message(['body', 'x'], 'Something odd', 'odd')).toBe('格式不正確')
    expect(message(['body', 'phone'], 'Value error, 手機號碼格式不正確，請重填', 'value_error')).toBe('手機號碼格式不正確，請重填')
    expect(message(['body', 'password'], 'String should have at least 12 characters', 'string_too_short')).toBe('密碼至少要 12 個字')
  })

  it('BUG-095：平台邊緣代理回的 JSON 不是後端寫的，用各頁自己的中文說法', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'error', code: 502, message: 'Application failed to respond', request_id: 'Zk3v9QxRabc' }), { status: 502 })))
    const err = await api.post('/admin/x').catch((e: unknown) => e)
    expect(apiErrorMessage(err, '更新失敗，請稍後再試')).toBe('更新失敗，請稍後再試')
  })

  it('BUG-100：素材上傳不把閘道的 HTML 錯誤頁跳給員工看', () => {
    expect(uploadErrorMessage(new ApiError(502, '<html><head><title>502 Bad Gateway</title>', false))).toBe('上傳失敗，請稍後再試')
    expect(uploadErrorMessage(new ApiError(413, '<html>413</html>', false))).toBe('檔案太大')
    expect(uploadErrorMessage(new ApiError(409, { message: '素材空間剩 3 MB' }))).toBe('素材空間剩 3 MB')
  })

  it('BUG-056：保存天數清空時不能儲存，欄位旁說明', async () => {
    const policy = {
      version: 1, cancelled_days: 365, completed_days: 365, open_overdue_days: 365, auto_run_enabled: false, admissions_days: null,
      updated_at: null, real_run_allowed: false, last_scheduled_on: null, preview: { total: 0, counts: {}, open_overdue_count: 0 },
    }
    mockGet({ '/admin/site-policies/retention': policy, '/public/site': { content: {} } })
    const { wrapper } = await mountWith(PoliciesView, { path: '/policies' })
    const days = wrapper.get('input[aria-label="已取消、未到場：結案後保留幾天"]')
    await days.setValue('')
    await days.trigger('change')
    await flushPromises()
    expect(wrapper.text()).toContain('請填天數')
    expect(button(wrapper, '儲存政策')!.attributes('disabled')).toBeDefined()
  })
})

const slot = { id: 's1', campus_key: 'yihua', slot_date: '2099-10-01', start_time: '10:00:00', end_time: '11:00:00', capacity: 2, booked_count: 0, closed: false }
async function openManual(path = '/visit-requests') {
  mockGet({ '/admin/slots': [slot], '/admin/visit-requests': [], '/admin/booking-config': {} })
  return mountWith(ManualVisitDialog, { path, props: { modelValue: true, campusKeys: ['yihua'] } })
}

describe('補登案件', () => {
  it('BUG-093：特殊連字號與全形數字都收', async () => {
    for (const phone of ['0912–345–678', '0912‑345‑678', '０９１２－３４５－６７８']) {
      expect(normalizePhoneInput(phone)).toBe('0912345678')
      expect(phoneError(phone)).toBe('')
    }
    await openManual()
    await type('input[placeholder="0912345678"]', '0912–345–678')
    expect(document.body.querySelector('.manual__missing')!.textContent).not.toContain('手機號碼格式不對')
  })

  it('BUG-056：Email 打錯寫在欄位說明裡，不送出', async () => {
    await openManual()
    await type('input[type="email"]', 'wang@gmail')
    expect(document.body.querySelector('.manual__missing')!.textContent).toContain('Email 格式不對')
    await type('input[type="email"]', 'wang@gmail.com')
    expect(document.body.querySelector('.manual__missing')!.textContent).not.toContain('Email')
  })

  it('BUG-059：填到一半按返回鍵先問一次；登入逾時算有未儲存的內容；關掉後不再攔', async () => {
    mockGet({ '/admin/slots': [slot], '/admin/visit-requests': [], '/admin/booking-config': {} })
    const open = ref(true)
    const list = defineComponent({ setup: () => () => h(ManualVisitDialog, { modelValue: open.value, campusKeys: ['yihua'], 'onUpdate:modelValue': (v: boolean) => { open.value = v } }) })
    const { router } = await mountRoutes('/visit-requests', { list })
    await flushPromises()
    expect(hasUnsavedChanges()).toBe(false)
    await type('input[placeholder="例如：王媽媽"]', '王媽媽')
    expect(hasUnsavedChanges()).toBe(true)
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel' as never)
    await router.push('/')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/visit-requests')
    open.value = false
    await flushPromises()
    expect(hasUnsavedChanges()).toBe(false)
    await router.push('/')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/')
  })
})

describe('聯絡對話框（BUG-061）', () => {
  const target = { id: 'v-1', version: 1, child_name: '王小安', stage: 'visited', follow_up_at: null, follow_up_owner_id: null }
  const closes = (wrapper: VueWrapper) => (wrapper.emitted('update:modelValue') ?? []).filter((e) => e[0] === false).length

  it('記錄聯絡按「取消」和 X 一樣先問', async () => {
    mockGet({})
    const { wrapper } = await mountWith(ContactLogDialog, { props: { modelValue: false, target } })
    await wrapper.setProps({ modelValue: true })
    await flushPromises()
    await type('textarea[aria-label="聯絡內容"]', '家長說下週回覆')
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel' as never)
    bodyButton('取消').click()
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(closes(wrapper)).toBe(0)
    confirm.mockResolvedValue('confirm' as never)
    bodyButton('取消').click()
    await flushPromises()
    expect(closes(wrapper)).toBe(1)
  })

  it('排下次聯絡選好了還沒存，取消先問；沒動就直接關', async () => {
    mockGet({})
    const { wrapper } = await mountWith(FollowUpDialog, { props: { modelValue: false, target, campusKey: 'yihua' } })
    await wrapper.setProps({ modelValue: true })
    await flushPromises()
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValue('cancel' as never)
    wrapper.findComponent({ name: 'NextFollowUpPicker' }).vm.$emit('update:modelValue', 'tomorrow')
    await flushPromises()
    bodyButton('取消').click()
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(closes(wrapper)).toBe(0)
    wrapper.findComponent({ name: 'NextFollowUpPicker' }).vm.$emit('update:modelValue', '')
    await flushPromises()
    bodyButton('取消').click()
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(closes(wrapper)).toBe(1)
  })
})

describe('參觀案件', () => {
  const past = { id: 'slot-old', slot_date: '2020-01-01', start_time: '10:00:00', end_time: '11:00:00' }
  const row = (id: string, name: string, changes: Record<string, unknown> = {}) => visitCase({ id, parent_name: name, status: 'confirmed', slot_id: past.id, slot: past, ...changes })

  it('BUG-057：背景重讀後還在清單上、仍可標記的保持勾選', async () => {
    let list = [row('r1', '黃志明'), row('r2', '林爸爸'), row('r3', '陳媽媽')]
    mockGet({ '/admin/visit-requests/view-counts': {}, '/admin/visit-requests': () => list })
    const { wrapper } = await mountWith(VisitRequestsView, { path: '/visit-requests?group=past&status=confirmed' })
    await wrapper.get('.requests-batch .el-checkbox input').setValue(true)
    expect(button(wrapper, '3 位標記已到場')).toBeDefined()
    // 切回分頁：林爸爸剛被同事標過、已經離開清單。
    list = [row('r1', '黃志明'), row('r3', '陳媽媽')]
    const later = Date.now() + 61_000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(button(wrapper, '2 位標記已到場')).toBeDefined()
  })

  it('BUG-058：只改了排序時，「清除篩選」會把排序回到預設', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
    mockGet({ '/admin/visit-requests/view-counts': {}, '/admin/visit-requests': [] })
    const { wrapper, router } = await mountWith(VisitRequestsView, { path: '/visit-requests?order=newest' })
    await wrapper.get('.filter-chips__clear button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.order).toBeUndefined()
    expect(wrapper.find('.filter-chips__clear').exists()).toBe(false)
  })

  it('BUG-101：場次已開始的案件，家長管理連結那一列不給「重寄確認信」；還沒開始的照舊', async () => {
    const mailOn = { '/admin/booking-config': { mode: 'slots', version: 1, parent_email_enabled: true } }
    mockGet({ ...mailOn, ...caseRoutes(row(VISIT_ID, '黃志明', { email: 'p@example.com' })) })
    const started = (await mountRoutes(`/visit-requests/${VISIT_ID}`, { detail: VisitDetailView })).wrapper
    expect(button(started, '重寄確認信')).toBeUndefined()
    expect(started.text()).toContain('參觀時間已過，不會再寄信')

    const future = { id: 'slot-new', slot_date: '2099-01-01', start_time: '10:00:00', end_time: '11:00:00' }
    mockGet({ ...mailOn, ...caseRoutes(row(VISIT_ID, '黃志明', { email: 'p@example.com', slot_id: future.id, slot: future })) })
    const upcoming = (await mountRoutes(`/visit-requests/${VISIT_ID}`, { detail: VisitDetailView })).wrapper
    expect(button(upcoming, '重寄確認信')).toBeDefined()
  })

  it('BUG-092：紀錄存好、重讀清單失敗時，不說「新增紀錄失敗」', async () => {
    let notesFail = false
    mockGet({
      ...caseRoutes(visitCase()),
      [`/admin/visit-requests/${VISIT_ID}/contact-notes`]: () => { if (notesFail) throw new ApiError(502, {}, false); return [] },
    })
    const post = vi.spyOn(api, 'post').mockResolvedValue({} as never)
    const error = vi.spyOn(ElMessage, 'error')
    const warning = vi.spyOn(ElMessage, 'warning')
    const { wrapper } = await mountRoutes(`/visit-requests/${VISIT_ID}`, { detail: VisitDetailView })
    const note = wrapper.findAll('textarea').find((t) => !t.attributes('disabled'))!
    await note.setValue('家長說下週回覆')
    notesFail = true
    await button(wrapper, '新增紀錄')!.trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
    expect(JSON.stringify(warning.mock.calls)).toContain('紀錄已經存好')
  })
})

it('BUG-094：月曆開在前景過了午夜，今天自己換到新的一天', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-12-23T23:59:00+08:00'))
  mockGet({ '/admin/visit-calendar': [], '/admin/visit-schedule': { campus_key: 'yihua', min_lead_hours: 24, max_advance_days: 60, rules: [], exceptions: [], version: 1 }, '/admin/booking-config': { mode: 'slots', version: 1 } })
  const { wrapper } = await mountWith(VisitCalendarView, { path: '/visit-calendar?campus=yihua' })
  const dayOf = () => wrapper.get('.calendar__day.is-today .calendar__date').text()
  expect(dayOf()).toContain('23')
  vi.advanceTimersByTime(120_000)
  await flushPromises()
  expect(dayOf()).toContain('24')
  expect(wrapper.get('.calendar__day.is-selected .calendar__date').text()).toContain('24')
})

it('BUG-096：錯誤回報快速換頁籤，較慢的舊回應不會蓋掉新的', async () => {
  const slow = deferred<unknown>()
  const group = (id: number, message: string) => ({ id, source: 'web', message, kind: 'Error', count: 1, first_seen_at: '2026-12-24T00:00:00Z', last_seen_at: '2026-12-24T00:00:00Z', resolved_at: null, samples: [] })
  mockGet({
    '/admin/error-groups?status=open': { items: [], open_count: 0 },
    '/admin/error-groups?status=resolved': () => slow.promise,
    '/admin/error-groups?status=all': { items: [group(2, '全部的那一筆')], open_count: 1 },
  })
  const { wrapper } = await mountWith(ErrorReportsPanel)
  const tabs = wrapper.findComponent({ name: 'ElRadioGroup' })
  tabs.vm.$emit('update:modelValue', 'resolved')
  tabs.vm.$emit('update:modelValue', 'all')
  await flushPromises()
  slow.resolve({ items: [group(1, '已處理的那一筆')], open_count: 1 })
  await flushPromises()
  expect(wrapper.text()).toContain('全部的那一筆')
  expect(wrapper.text()).not.toContain('已處理的那一筆')
})

it('BUG-097：操作者名單讀不到時保留篩選', async () => {
  const get = mockGet({
    '/admin/audit-log/actors': () => { throw new ApiError(502, {}, false) },
    '/admin/audit-log': [],
  })
  const { router } = await mountWith(AuditView, { path: '/audit?actor=user-1' })
  await flushPromises()
  expect(router.currentRoute.value.query.actor).toBe('user-1')
  const last = pathsTo(get, '/admin/audit-log').filter((p) => !p.includes('/actors')).at(-1)!
  expect(last).toContain('user-1')
})

describe('頁首數字與總覽彙總', () => {
  it('BUG-099：寫入後的重讀不沿用寫入前送出的請求，舊回應較晚回來也不倒退', async () => {
    setActivePinia(createPinia())
    const store = useOpenRequestsStore()
    const [before, after] = [deferred<{ my_unread_notifications: number }>(), deferred<{ my_unread_notifications: number }>()]
    const get = vi.spyOn(api, 'get').mockReturnValueOnce(before.promise as never).mockReturnValueOnce(after.promise as never)
    const background = store.loadSummary()
    const reread = store.loadSummary({ fresh: true })
    expect(get).toHaveBeenCalledTimes(2)
    after.resolve({ my_unread_notifications: 1 })
    expect(await reread).toEqual({ my_unread_notifications: 1 })
    before.resolve({ my_unread_notifications: 9 })
    expect(await background).toEqual({ my_unread_notifications: 1 })
    expect(store.myNotices).toBe(1)
  })

  const notice = (id: string) => ({ id, kind: 'content_review_submitted', content_kind: 'home_about', campus_key: null, read_at: null, created_at: '2026-12-24T00:00:00Z' })
  it('BUG-060：標已讀後頁首的未讀數當場跟著變', async () => {
    mockGet({ '/admin/my-notifications': [notice('a'), notice('b')], '/admin/releases': { items: [], next_before: null }, '/admin/publish-jobs': [] })
    vi.spyOn(api, 'post').mockResolvedValue({ read_at: '2026-12-24T01:00:00Z' } as never)
    const { wrapper } = await mountWith(PublishHistoryView, { path: '/releases' })
    const store = useOpenRequestsStore((wrapper.vm.$ as unknown as { appContext: { config: { globalProperties: { $pinia: never } } } }).appContext.config.globalProperties.$pinia)
    store.apply({ my_unread_notifications: 2 })
    await button(wrapper, '全部標記已讀')!.trigger('click')
    await flushPromises()
    expect(store.myNotices).toBe(0)
  })

  it('BUG-089：這一頁都和自己校無關、還有更早的，不說「還沒有任何發布紀錄」', async () => {
    mockGet({ '/admin/my-notifications': [], '/admin/releases': { items: [], next_before: '2026-12-01T00:00:00Z' }, '/admin/publish-jobs': [] })
    const { wrapper } = await mountWith(PublishHistoryView, { path: '/releases' })
    expect(wrapper.text()).not.toContain('還沒有任何發布紀錄')
    expect(wrapper.text()).toContain('載入更早的紀錄')
  })
})
