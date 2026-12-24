// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, watch, type App, type Component } from 'vue'
import { validBooking } from './visit-form-mount'
import { fetchCampusBooking } from '../app/composables/useCampusBooking'
import { useParentVisit } from '../app/composables/useParentVisit'
import { canChangeOnline, errorSummary, validateVisitContact } from '../app/utils/visit-form'
import { visitResultCopy } from '../app/utils/visit-result'

// 2026-12-24 第二輪稽核的預約流程：送出中與送出失敗的播報、草稿、記住的預約、修改期限、焦點。整個元件真的掛起來測。
const stubs = { computed, ref, reactive, watch, nextTick, onMounted, onBeforeUnmount }
const config = {
  campus_key: 'yihua', mode: 'slots', version: 3, line_url: null, phone: null as string | null, external_url: null, message: null,
  parent_email_enabled: true, turnstile_site_key: null, privacy_notice: null, parent_change_deadline_hours: 24
}
const bookingConfig = ref<Record<string, unknown> | null>(config)
const hinted = ref(false)
const refreshConfig = vi.fn(async () => {})
const Stub = defineComponent({ inheritAttrs: false, render: () => h('span') })
const campus = { key: 'yihua', name: '義華校', address: '高雄市三民區義華路 68 號', district: '三民區', phone: '07-392-8366', image: 'yihua-exterior-v2' }
const visitPath = '/public/visit-requests'

let app: App | undefined
let host: HTMLElement
let answers: Record<string, () => Promise<unknown>>
let calls: string[]
const settle = async () => { for (let i = 0; i < 10; i++) { await Promise.resolve(); await nextTick() } }
const apiError = (status: number, code: string) => ({ response: { status }, data: { detail: { code } } })
const draft = () => JSON.parse(sessionStorage.getItem('ivy-visit-draft') || 'null')
const alertText = () => [...host.querySelectorAll('form [role="alert"]')].map(el => el.textContent).join('')

function mount(component: Component, props: Record<string, unknown>, real: Record<string, Component> = {}) {
  host = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(component, props) })
  for (const name of ['ResponsivePicture', 'NuxtLink', 'VisitRememberedNotice', 'VisitDatePicker', 'PrivacyNoticeDialog', 'VisitCalendarActions', 'VisitLineNotify', 'SiteHeader', 'SiteFooter']) {
    app.component(name, real[name] ?? Stub)
  }
  app.mount(host)
  return settle()
}
const formProps = shallowReactive({ booking: {}, campuses: [campus], routeCampus: 'yihua', policyPath: null })
async function mountForm(saved: object | null = validBooking.draft, real: Record<string, Component> = {}) {
  if (saved) sessionStorage.setItem('ivy-visit-draft', JSON.stringify(saved))
  const { default: VisitForm } = await import('../app/components/VisitForm.vue')
  await mount(VisitForm as Component, formProps, real)
}
const submit = async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle() }
const type = async (selector: string, value: string) => {
  const input = host.querySelector<HTMLInputElement>(selector)!
  input.value = value
  input.dispatchEvent(new Event('input'))
  await settle()
}

beforeEach(() => {
  for (const [name, value] of Object.entries(stubs)) vi.stubGlobal(name, value)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => key === 'visit-remembered-hint' ? hinted : ref(init()))
  vi.stubGlobal('useRouter', () => ({ push: vi.fn(), replace: vi.fn(), currentRoute: ref({ fullPath: '/visit/yihua' }) }))
  vi.stubGlobal('useRoute', () => reactive({ path: '/visit/manage', query: {}, hash: '' }))
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('usePublishedSite', async () => ({ data: ref({ content: { campuses: [] } }) }))
  vi.stubGlobal('useNuxtApp', () => ({ payload: { data: {} } }))
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { telemetryEnabled: false, lineLiffId: '' } }))
  vi.stubGlobal('useRememberedCampus', () => ({ recall: () => null, remember: () => {} }))
  vi.stubGlobal('useCampusBooking', () => ({ data: bookingConfig, pending: ref(false), error: ref(null), refresh: refreshConfig }))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.useFakeTimers({ now: new Date('2026-12-24T02:00:00Z'), toFake: ['Date'] })
  bookingConfig.value = config
  hinted.value = false
  formProps.routeCampus = 'yihua'
  refreshConfig.mockReset().mockResolvedValue(undefined)
  calls = []
  answers = {
    '/public/slots': async () => validBooking.slots,
    [visitPath]: async () => ({ receipt_id: 'r1', status: 'confirmed', manage_path: '/visit/manage#token=t', line_notify: null }),
    '/public/booking-config/yihua': async () => config,
  }
  vi.stubGlobal('$fetch', vi.fn(async (url: string) => {
    calls.push(url)
    const answer = Object.entries(answers).find(([path]) => url.endsWith(path))
    if (!answer) throw new Error(`測試沒準備 ${url}`)
    return answer[1]()
  }))
})
afterEach(() => {
  app?.unmount()
  app = undefined
  document.body.innerHTML = ''
  sessionStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('送出失敗的朗讀（BUG-033）', () => {
  it('清單只在按下送出時寫一次、照畫面順序；補欄位不改寫，全部補完就拿掉', async () => {
    await mountForm(null)
    await submit()
    const first = alertText()
    expect(first).toMatch(/參觀日期.*寶貝姓名.*出生年月日.*家長稱呼.*手機號碼/)
    await type('#child-name', '小')
    await type('#parent-name', '陳')
    expect(alertText()).toBe(first)
    const node = host.querySelector('form [role="alert"]')
    await submit()
    expect(host.querySelector('form [role="alert"]')).not.toBe(node)
    expect(alertText()).not.toContain('寶貝姓名')
  })

  it('errorSummary：沒有錯誤是空字串', () => {
    expect(errorSummary({})).toBe('')
    expect(errorSummary({ phone: 'P', visitDate: 'D' })).toBe('請確認標示的欄位：D P')
  })
})

describe('送出中（BUG-034）', () => {
  it('焦點留在送出鈕、播報正在預約，重複按不會再送一次', async () => {
    let finish!: (value: unknown) => void
    answers[visitPath] = () => new Promise((resolve) => { finish = resolve })
    await mountForm()
    host.querySelector<HTMLInputElement>('#parent-phone')!.focus()
    await submit()
    const button = host.querySelector<HTMLButtonElement>('button[type="submit"]')!
    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(button)
    expect([...host.querySelectorAll('form [role="status"]')].some(el => el.textContent?.includes('正在預約'))).toBe(true)
    await submit()
    expect(calls.filter(url => url.endsWith(visitPath))).toHaveLength(1)
    finish({ receipt_id: 'r1', status: 'confirmed', manage_path: null })
    await settle()
    expect(document.activeElement?.id).toBe('booking-result')
  })
})

describe('分頁暫存', () => {
  it('預約成功後按上一頁不會把資料寫回；真的改了欄位才重新存（BUG-035）', async () => {
    await mountForm()
    await submit()
    expect(draft()).toBeNull()
    formProps.routeCampus = ''
    await settle()
    expect(draft()).toBeNull()
    formProps.routeCampus = 'yihua'
    await settle()
    expect(draft()).toBeNull()
    await type('#parent-name', '林爸爸')
    expect(draft()).toMatchObject({ parentName: '林爸爸', phone: '0912345678' })
  })

  it('場次讀取失敗時，暫存裡選好的日期與場次留著（BUG-074）', async () => {
    answers['/public/slots'] = async () => { throw new Error('offline') }
    await mountForm()
    await type('#child-name', '小樹')
    expect(draft()).toMatchObject({ visitDate: '2027-01-05', slotId: 'slot-1', childName: '小樹' })
  })
})

describe('選校卡的參觀方式（BUG-073）', () => {
  it('第一次讀不到，回到選校時補讀', async () => {
    const { default: VisitForm } = await import('../app/components/VisitForm.vue')
    formProps.routeCampus = ''
    answers['/public/booking-config/yihua'] = async () => { throw new Error('503') }
    await mount(VisitForm as Component, formProps)
    expect(host.textContent).not.toContain('可線上預約')
    answers['/public/booking-config/yihua'] = async () => config
    formProps.routeCampus = 'yihua'
    await settle()
    formProps.routeCampus = ''
    await settle()
    expect(host.textContent).toContain('可線上預約')
  })
})

describe('填表途中改成來電（BUG-075）', () => {
  it('表單已經收起來，就不叫家長再送出一次', async () => {
    answers[visitPath] = async () => { throw apiError(409, 'BOOKING_CONFIG_CHANGED') }
    refreshConfig.mockImplementation(async () => { bookingConfig.value = { ...config, mode: 'phone', phone: '07-3928366' } })
    await mountForm()
    await submit()
    expect(host.querySelector('form')).toBeNull()
    expect(host.querySelector('.visit-submit-error')!.textContent).toBe('這個校區目前不接受線上預約表單，請改用其他聯絡方式。')
  })
  it('還是線上表單時照舊', async () => {
    answers[visitPath] = async () => { throw apiError(409, 'BOOKING_CONFIG_CHANGED') }
    await mountForm()
    await submit()
    expect(host.querySelector('.visit-submit-error')!.textContent).toContain('再送出一次')
  })
})

describe('修改期限（BUG-069）', () => {
  it('canChangeOnline 用台北時間算；沒有期限欄位（舊版 API）當作可以改', () => {
    const slot = { slot_date: '2026-12-25', start_time: '09:30:00' }
    const at = (iso: string) => Date.parse(iso)
    expect(canChangeOnline(slot, 24, at('2026-12-24T01:29:00Z'))).toBe(true)
    expect(canChangeOnline(slot, 24, at('2026-12-24T01:30:00Z'))).toBe(false)
    expect(canChangeOnline(slot, undefined, at('2026-12-25T01:29:00Z'))).toBe(true)
  })
  it('約好當下就過了期限：送出列與結果頁都請家長來電，不保證可以線上改', async () => {
    const soon = { ...validBooking.slots[0], slot_date: '2026-12-24', start_time: '16:00:00', end_time: '17:00:00' }
    answers['/public/slots'] = async () => [soon]
    await mountForm({ ...validBooking.draft, visitDate: soon.slot_date })
    expect(host.querySelector('.visit-submit-summary')!.textContent).toContain('請來電 07-392-8366')
    await submit()
    const result = host.querySelector('#booking-result')!
    expect(result.textContent).not.toContain('就能改場次')
    expect(result.textContent).toContain('已過線上修改期限')
    expect(result.querySelector('.visit-result-next .button.primary')!.getAttribute('href')).toBe('tel:07-392-8366')
    expect(result.querySelector('a[href^="/visit/manage"]')!.textContent).toBe('查看預約')
  })
  it('結果文案：過了期限不再叫家長從連結改', () => {
    const copy = visitResultCopy('booked', { emailEnabled: true, email: 'a@b.co', canChange: false })
    expect(copy.body).toContain('確認信已寄到 a***@b.co')
    expect(copy.body).toContain('請直接來電')
    expect(copy.body).not.toContain('連結進入')
  })
})

describe('全形 Email（BUG-077）', () => {
  it('轉半形後驗證；@ 前面是中文就請家長重填', () => {
    const contact = { parentName: '陳', phone: '0912345678' }
    expect(validateVisitContact({ ...contact, email: 'ａｂｃ＠ｅｘａｍｐｌｅ．ｃｏｍ' }).email).toBeUndefined()
    expect(validateVisitContact({ ...contact, email: "o'neil+a?b@example.com" }).email).toBeUndefined()
    expect(validateVisitContact({ ...contact, email: '家長@example.com' }).email).toContain('有效的 Email')
  })
})

describe('LIFF 旗標（BUG-117）', () => {
  it('fetchCampusBooking 帶得到 line_liff_enabled 與修改期限；舊版 API 沒有就當沒開', async () => {
    answers['/public/booking-config/yihua'] = async () => ({ ...config, line_liff_enabled: true })
    expect(await fetchCampusBooking('yihua')).toMatchObject({ line_liff_enabled: true, parent_change_deadline_hours: 24 })
    answers['/public/booking-config/minghua'] = async () => ({ campus_key: 'minghua', mode: 'phone', version: 1 })
    expect(await fetchCampusBooking('minghua')).toMatchObject({ line_liff_enabled: false, parent_change_deadline_hours: null })
  })
})

describe('記住的預約', () => {
  const booked = { campus_key: 'yihua', campus_name: '義華校', slot_date: '2027-01-05', start_time: '10:00:00', end_time: '11:00:00' }
  const notice = async () => (await import('../app/components/VisitRememberedNotice.vue')).default as Component

  it('這個分頁剛約好、頁面卻是預約前的 HTML（沒有 hint）：照樣查得到（BUG-072）', async () => {
    await mountForm()
    await submit()
    app!.unmount()
    hinted.value = false
    answers['/public/visit-remembered'] = async () => booked
    await mount(await notice(), {})
    expect(host.textContent).toContain('您已預約義華校參觀')
    // 旗標只說「有約」，不含任何預約內容。
    expect(sessionStorage.getItem('ivy-visit-booked')).toBe('1')
  })
  it('沒約過就不打 API；伺服器說已失效就清掉旗標', async () => {
    await mount(await notice(), {})
    expect(calls).toEqual([])
    app!.unmount()
    sessionStorage.setItem('ivy-visit-booked', '1')
    answers['/public/visit-remembered'] = async () => undefined
    await mount(await notice(), {})
    expect(sessionStorage.getItem('ivy-visit-booked')).toBeNull()
  })
  it('按「不是我的預約」後焦點交給預約區塊（BUG-064）', async () => {
    hinted.value = true
    answers['/public/visit-remembered'] = async () => booked
    await mountForm(null, { VisitRememberedNotice: await notice() })
    const button = host.querySelector<HTMLButtonElement>('.visit-remembered-forget')!
    button.focus()
    button.click()
    await settle()
    expect(host.querySelector('.visit-remembered')).toBeNull()
    expect(document.activeElement).toBe(host.querySelector('.visit-stage'))
  })
})

const record = {
  id: 'visit-1', campus_key: 'yihua', status: 'confirmed', parent_name: '王媽媽', phone: '0999000001', email: 'wang@example.com',
  child_name: '小安', child_birthdate: '2022-05-01', version: 3, can_edit: true, can_cancel: true, can_reschedule: true,
  campus_name: '義華校', campus_active: true, campus_phone: '07-3928366', change_deadline: '2027-01-04T02:00:00Z', change_deadline_hours: 24,
  slot: { id: 'slot-0', slot_date: '2027-01-04', start_time: '10:00:00', end_time: '11:00:00' }
}

describe('家長管理頁', () => {
  it('這筆其實已經在選的場次：重讀後講清楚，不說「無法預約」（BUG-070）', async () => {
    const state = useParentVisit()
    answers['/visit-manage/me'] = async () => record
    await state.initialize()
    answers['/visit-manage/me'] = async () => ({ ...record, slot: { id: 'slot-1', slot_date: '2027-01-05', start_time: '10:00:00', end_time: '11:00:00' } })
    answers['/reschedule'] = async () => { throw apiError(409, 'SAME_SLOT') }
    expect(await state.reschedule('slot-1')).toBe(true)
    expect(state.visit.value?.slot?.id).toBe('slot-1')
    expect(state.error.value).toBe('')
    expect(state.notice.value).toContain('已經在這個場次')
  })
  it('場次額滿時也重讀這筆預約，選單不留目前這一場', async () => {
    const state = useParentVisit()
    answers['/visit-manage/me'] = async () => record
    await state.initialize()
    answers['/visit-manage/me'] = async () => ({ ...record, slot: { id: 'slot-1', slot_date: '2027-01-05', start_time: '10:00:00', end_time: '11:00:00' } })
    answers['/reschedule'] = async () => { throw apiError(409, 'SLOT_FULL') }
    expect(await state.reschedule('slot-9')).toBe(false)
    expect(state.visit.value?.slot?.id).toBe('slot-1')
    expect(state.slots.value).toEqual([])
    expect(state.error.value).toContain('重新選擇其他場次')
  })
  it('改 Email 換發連結時講清楚（BUG-071）；ALREADY_BOOKED 用伺服器的說明（BUG-076）', async () => {
    const state = useParentVisit()
    answers['/visit-manage/me'] = async () => record
    await state.initialize()
    answers['/visit-manage/me'] = async () => ({ ...record, email: 'new@example.com', link_reissued: true, link_emailed: true })
    await state.updateDetails({ email: 'new@example.com' })
    expect(state.notice.value).toBe('資料已更新。原本的修改連結已失效，新的連結會寄到 n***@example.com。')
    answers['/visit-manage/me'] = async () => { throw { response: { status: 409 }, data: { detail: { code: 'ALREADY_BOOKED', message: '這支手機已經有另一筆' } } } }
    expect(await state.updateDetails({ phone: '0922333444' })).toBe(false)
    expect(state.error.value).toBe('這支手機已經有另一筆')
  })

  it('收起面板回到打開它的按鈕、重新載入交給訊息區（BUG-064）', async () => {
    answers['/visit-manage/me'] = async () => record
    const { default: Manage } = await import('../app/pages/visit/manage.vue')
    const { Suspense } = await import('vue')
    host = document.body.appendChild(document.createElement('div'))
    app = createApp({ render: () => h(Suspense, null, { default: () => h(Manage as Component) }) })
    for (const name of ['NuxtLink', 'SiteHeader', 'SiteFooter', 'VisitDatePicker', 'VisitCalendarActions', 'VisitLineNotify']) app.component(name, Stub)
    app.mount(host)
    await settle()
    const press = async (label: string) => {
      const button = [...host.querySelectorAll('button')].find(el => el.textContent === label)!
      button.focus()
      button.click()
      await settle()
    }
    for (const [open, close] of [['改場次', '返回預約'], ['修改資料', '返回預約'], ['取消預約', '保留預約']] as const) {
      await press(open)
      await press(close)
      expect(document.activeElement?.textContent).toBe(open)
    }
    await press('重新載入預約')
    expect(document.activeElement).not.toBe(document.body)
    expect(host.querySelector('.parent-visit-card')!.contains(document.activeElement)).toBe(true)
  })
})
