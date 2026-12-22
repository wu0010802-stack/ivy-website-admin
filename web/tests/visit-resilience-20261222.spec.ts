// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type App, type Component } from 'vue'
import { validBooking } from './visit-form-mount'

// 2026-12-22 全站檢查：預約頁在弱訊號、API 重啟、從管理頁按上一頁這三種情況下會卡住或說錯話。整個元件真的掛起來測。
vi.stubGlobal('computed', computed)
vi.stubGlobal('ref', ref)
vi.stubGlobal('reactive', reactive)
vi.stubGlobal('watch', watch)
vi.stubGlobal('nextTick', nextTick)
vi.stubGlobal('onMounted', onMounted)
vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
vi.stubGlobal('useState', <T>(key: string, init: () => T) => ref(key === 'visit-remembered-hint' ? true : init()))
vi.stubGlobal('useRouter', () => ({ push: vi.fn(), replace: vi.fn(), currentRoute: ref({ fullPath: '/visit/yihua' }) }))
vi.stubGlobal('useNuxtApp', () => ({ payload: { data: {} } }))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { telemetryEnabled: false, lineLiffId: '' } }))
vi.stubGlobal('useRememberedCampus', () => ({ recall: () => null, remember: () => {} }))

const config = {
  campus_key: 'yihua', mode: 'slots', version: 3, line_url: null, phone: null, external_url: null, message: null,
  parent_email_enabled: true, turnstile_site_key: null, privacy_notice: null
}
const bookingConfig = ref<Record<string, unknown> | null>(config)
const bookingError = ref<unknown>(null)
const refreshConfig = vi.fn(async () => {})
vi.stubGlobal('useCampusBooking', () => ({ data: bookingConfig, pending: ref(false), error: bookingError, refresh: refreshConfig }))

const Stub = defineComponent({ inheritAttrs: false, render: () => h('span') })
const campus = { key: 'yihua', name: '義華校', address: '高雄市三民區義華路 68 號', district: '三民區', phone: '07-392-8366', image: 'yihua-exterior-v2' }

let app: App | undefined
let host: HTMLElement
let requests: { url: string; options: Record<string, unknown> }[]
let answers: Record<string, () => Promise<unknown>>
const settle = async () => { for (let i = 0; i < 8; i++) { await Promise.resolve(); await nextTick() } }
const httpError = (status: number) => Object.assign(new Error(String(status)), { response: { status } })
const restored = () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) }

function mount(component: Component, props: Record<string, unknown>) {
  host = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(component, props) })
  for (const name of ['ResponsivePicture', 'NuxtLink', 'VisitRememberedNotice', 'VisitDatePicker', 'PrivacyNoticeDialog', 'VisitCalendarActions', 'VisitLineNotify']) app.component(name, Stub)
  app.mount(host)
  return settle()
}
async function mountForm() {
  sessionStorage.setItem('ivy-visit-draft', JSON.stringify(validBooking.draft))
  const { default: VisitForm } = await import('../app/components/VisitForm.vue')
  await mount(VisitForm as Component, { booking: {}, campuses: [campus], routeCampus: 'yihua', policyPath: null })
}

beforeEach(() => {
  bookingConfig.value = config
  bookingError.value = null
  refreshConfig.mockReset().mockResolvedValue(undefined)
  vi.useFakeTimers({ now: new Date('2026-12-22T02:00:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  requests = []
  answers = {
    '/public/slots': async () => validBooking.slots,
    '/public/visit-requests': async () => ({ receipt_id: 'r1', status: 'confirmed', manage_path: '/visit/manage#token=t', line_notify: null }),
  }
  vi.stubGlobal('$fetch', vi.fn(async (url: string, options: Record<string, unknown> = {}) => {
    requests.push({ url, options })
    const answer = Object.entries(answers).find(([path]) => url.endsWith(path))
    if (!answer) throw new Error(`測試沒準備 ${url}`)
    return answer[1]()
  }))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => {
  app?.unmount()
  app = undefined
  document.body.innerHTML = ''
  sessionStorage.clear()
  vi.useRealTimers()
})

describe('弱訊號：讀場次與送單都有逾時', () => {
  it('讀場次與送出預約都帶 timeout，不會一直停在「正在讀取／正在預約」', async () => {
    await mountForm()
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    const timeoutOf = (path: string) => requests.find(({ url }) => url.endsWith(path))?.options.timeout
    expect(timeoutOf('/public/slots')).toBeGreaterThan(0)
    expect(timeoutOf('/public/slots')).toBeLessThanOrEqual(15_000)
    // GET 預設會自動再試一次，等待就變兩倍
    expect(requests.find(({ url }) => url.endsWith('/public/slots'))?.options.retry).toBe(0)
    expect(timeoutOf('/public/visit-requests')).toBeGreaterThanOrEqual(15_000)
    expect(host.querySelector('#booking-result')).not.toBeNull()
  })

  it('送單逾時：保留填好的資料、請家長再按一次，重送用同一把 key', async () => {
    answers['/public/visit-requests'] = async () => { throw new Error('[TimeoutError]: The operation was aborted due to timeout') }
    await mountForm()
    const press = async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle() }
    await press()
    expect(host.querySelector('.visit-submit-retry')?.textContent).toContain('可以直接再按一次')
    expect(host.querySelector<HTMLInputElement>('input[type="tel"]')!.value).toBe('0912345678')
    await press()
    const keys = requests.filter(({ url }) => url.endsWith('/public/visit-requests')).map(({ options }) => (options.headers as Record<string, string>)['Idempotency-Key'])
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBeTruthy()
    expect(keys[1]).toBe(keys[0])
  })
})

describe('伺服器渲染時剛好讀不到預約設定（API 重啟中）', () => {
  it('幾秒後自己重讀；讀到就不再試', async () => {
    bookingConfig.value = null
    bookingError.value = httpError(502)
    refreshConfig.mockImplementation(async () => { bookingConfig.value = config; bookingError.value = null })
    await mountForm()
    expect(refreshConfig).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2_000)
    await settle()
    expect(refreshConfig).toHaveBeenCalledTimes(1)
    expect(host.querySelector('form')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refreshConfig).toHaveBeenCalledTimes(1)
  })

  it('一直讀不到最多試兩次；離開頁面就不試', async () => {
    bookingConfig.value = null
    bookingError.value = httpError(502)
    await mountForm()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refreshConfig).toHaveBeenCalledTimes(2)
    app!.unmount()
    app = undefined
    refreshConfig.mockClear()
    await mountForm()
    app!.unmount()
    app = undefined
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refreshConfig).not.toHaveBeenCalled()
  })

  it('設定正常時不多打', async () => {
    await mountForm()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(refreshConfig).not.toHaveBeenCalled()
  })
})

describe('從管理頁按上一頁，瀏覽器還原離開前的畫面（bfcache）', () => {
  const book = async () => {
    await mountForm()
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    expect(host.querySelector('#booking-result')).not.toBeNull()
  }

  it('從結果畫面的「修改或取消預約」離開再回來：收起舊結果，重新讀場次', async () => {
    await book()
    const link = host.querySelector<HTMLAnchorElement>('a[href^="/visit/manage"]')!
    link.addEventListener('click', event => event.preventDefault())
    link.click()
    const before = requests.filter(({ url }) => url.endsWith('/public/slots')).length
    restored()
    await settle()
    expect(host.querySelector('#booking-result')).toBeNull()
    expect(host.querySelector('form')).not.toBeNull()
    expect(requests.filter(({ url }) => url.endsWith('/public/slots')).length).toBe(before + 1)
  })

  it('從別的地方回來（LINE、行事曆）：結果與修改連結留著', async () => {
    await book()
    restored()
    await settle()
    expect(host.querySelector('#booking-result')).not.toBeNull()
    expect(host.querySelector('a[href^="/visit/manage"]')).not.toBeNull()
  })
})

describe('這台裝置記住的預約（VisitRememberedNotice）', () => {
  const visit = { campus_key: 'yihua', campus_name: '義華校', slot_date: '2027-01-05', start_time: '10:00:00', end_time: '11:00:00' }
  const openButton = () => host.querySelector<HTMLButtonElement>('.visit-remembered-open')
  async function mountNotice() {
    answers['/public/visit-remembered'] = async () => visit
    const { default: Notice } = await import('../app/components/VisitRememberedNotice.vue')
    await mount(Notice as Component, { campusName: () => '義華校' })
    expect(openButton()).not.toBeNull()
  }

  it('按「修改或取消預約」離開再回來：按鈕按得動，場次換成剛改好的', async () => {
    vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    await mountNotice()
    answers['/public/visit-remembered/open'] = async () => null
    openButton()!.click()
    await settle()
    expect(openButton()!.disabled).toBe(true)
    answers['/public/visit-remembered'] = async () => ({ ...visit, slot_date: '2027-01-12', start_time: '14:30:00', end_time: '15:30:00' })
    restored()
    await settle()
    expect(openButton()!.disabled).toBe(false)
    expect(host.textContent).toContain('1 月 12 日')
  })

  it('斷線或伺服器 5xx：不說連結失效，按鈕留著可以再按', async () => {
    await mountNotice()
    for (const error of [new Error('Failed to fetch'), httpError(503)]) {
      answers['/public/visit-remembered/open'] = async () => { throw error }
      openButton()!.click()
      await settle()
      expect(host.textContent).not.toContain('已失效')
      expect(host.textContent).toContain('請稍後再按一次')
      expect(openButton()!.disabled).toBe(false)
    }
  })

  it('後端回 401 才說連結已失效', async () => {
    await mountNotice()
    answers['/public/visit-remembered/open'] = async () => { throw httpError(401) }
    openButton()!.click()
    await settle()
    expect(openButton()).toBeNull()
    expect(host.textContent).toContain('這筆預約的連結已失效')
  })
})
