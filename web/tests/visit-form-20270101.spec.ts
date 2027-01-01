// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, createSSRApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, watch, type App, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { validBooking } from './visit-form-mount'
import { childBirthdateNote, normalizeVisitPhone, validateVisitContact } from '../app/utils/visit-form'
import { visitCalendarEvent } from '../app/utils/visit-calendar'
import { resetTurnstileLoader } from '../app/utils/turnstile'

// 2027-01-01 預約表單的一批修正：接手前填的欄位、送出途中換校、重複預約的說明、第二筆預約、讀取失敗後再進來、
// Google 日曆、生日提示、手機格式、驗證延後載入。整個元件真的掛起來測。
const reportBookingLead = vi.hoisted(() => vi.fn())
vi.mock('../app/utils/third-party-analytics', () => ({ reportBookingLead }))

const config = {
  campus_key: 'yihua', mode: 'slots', version: 3, line_url: null, phone: null, external_url: null, message: null,
  parent_email_enabled: true, turnstile_site_key: null as string | null, privacy_notice: null, parent_change_deadline_hours: 24
}
const configs = reactive<Record<string, Record<string, unknown> | null>>({})
const configError = ref<unknown>(null)
const pending = ref(false)
const hinted = ref(false)
const refresh = vi.fn(async () => {})
const Stub = defineComponent({ inheritAttrs: false, render: () => h('span') })
const Calendar = defineComponent({ props: ['campus', 'slot', 'uid'], render() { return h('i', { class: 'calendar' }, `${this.campus.name}|${this.slot.slot_date}`) } })
const yihua = { key: 'yihua', name: '義華校', address: '高雄市三民區義華路 68 號', district: '三民區', phone: '07-392-8366', image: 'yihua-exterior-v2' }
const chongde = { key: 'chongde', name: '崇德校', address: '高雄市左營區', district: '左營區', phone: '07-349-8880', image: 'chongde-exterior-v2' }
const visitPath = '/public/visit-requests'
// 送單前後的核對帶 check=true，不計入「記住的預約」顯示次數。
const rememberedPath = '/public/visit-remembered?check=true'

let app: App | undefined
let host: HTMLElement
let answers: Record<string, () => Promise<unknown>>
let calls: string[]
const formProps = shallowReactive({ booking: {}, campuses: [yihua, chongde], routeCampus: 'yihua', policyPath: null })
const settle = async () => { for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() } }
const apiError = (status: number, code: string) => ({ response: { status }, data: { detail: { code } } })
const booked = (slot = '2027-01-10', campus = 'yihua') => ({ campus_key: campus, campus_name: '義華校', slot_date: slot, start_time: '10:00:00', end_time: '11:00:00' })

async function makeApp(create: typeof createApp) {
  const { default: VisitForm } = await import('../app/components/VisitForm.vue')
  const made = create({ render: () => h(VisitForm as Component, formProps) })
  for (const name of ['ResponsivePicture', 'NuxtLink', 'VisitRememberedNotice', 'VisitDatePicker', 'PrivacyNoticeDialog', 'VisitLineNotify']) made.component(name, Stub)
  made.component('VisitCalendarActions', Calendar)
  return made
}
async function mountForm(draft: object | null = validBooking.draft) {
  if (draft) sessionStorage.setItem('ivy-visit-draft', JSON.stringify(draft))
  host = document.body.appendChild(document.createElement('div'))
  app = await makeApp(createApp)
  app.mount(host)
  await settle()
}
const submit = async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle() }
const go = async (key: string) => { formProps.routeCampus = key; await settle() }
const topError = () => host.querySelector('.visit-submit-error')?.textContent ?? ''
const result = () => host.querySelector('#booking-result')!

beforeEach(() => {
  for (const [name, value] of Object.entries({ computed, ref, reactive, watch, nextTick, onMounted, onBeforeUnmount })) vi.stubGlobal(name, value)
  vi.stubGlobal('useState', (key: string, init: () => unknown) => key === 'visit-remembered-hint' ? hinted : ref(init()))
  vi.stubGlobal('useRouter', () => ({ push: vi.fn(), replace: vi.fn(), currentRoute: ref({ fullPath: '/visit/yihua' }) }))
  vi.stubGlobal('useNuxtApp', () => ({ payload: { data: {} } }))
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { telemetryEnabled: false, lineLiffId: '' } }))
  vi.stubGlobal('useRememberedCampus', () => ({ recall: () => null, remember: () => {} }))
  vi.stubGlobal('useCampusBooking', (key: { value: string }) => ({ data: computed(() => configs[key.value] ?? null), pending, error: configError, refresh }))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.useFakeTimers({ now: new Date('2027-01-01T02:00:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  configs.yihua = { ...config }
  configs.chongde = { ...config, campus_key: 'chongde', mode: 'paused', parent_email_enabled: false }
  configError.value = null
  pending.value = false
  hinted.value = false
  formProps.routeCampus = 'yihua'
  refresh.mockReset().mockResolvedValue(undefined)
  reportBookingLead.mockReset()
  calls = []
  answers = {
    '/public/slots': async () => validBooking.slots,
    [visitPath]: async () => ({ receipt_id: 'r1', status: 'confirmed', manage_path: '/visit/manage#token=t', line_notify: null }),
    [rememberedPath]: async () => undefined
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
  document.head.innerHTML = ''
  sessionStorage.clear()
  resetTurnstileLoader()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('程式接手前家長已經填的欄位', () => {
  async function hydrateWith(fill: (root: HTMLElement) => void) {
    const html = await renderToString(await makeApp(createSSRApp))
    host = document.body.appendChild(document.createElement('div'))
    host.innerHTML = html
    fill(host)
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
    app = await makeApp(createSSRApp)
    app.mount(host)
    await settle()
    expect(warn.mock.calls.flat().join(' ')).not.toMatch(/hydrat/i)
    warn.mockRestore()
  }
  const value = (selector: string) => host.querySelector<HTMLInputElement>(selector)!.value
  const fillAll = (root: HTMLElement) => {
    const texts = { '#child-name': '小樹', '#child-birthdate': '2024-05-05', '#parent-name': '林爸爸', '#parent-phone': '0955000111', '#parent-email': 'lin@example.com' }
    for (const [selector, text] of Object.entries(texts)) root.querySelector<HTMLInputElement>(selector)!.value = text
    root.querySelector<HTMLInputElement>('input[name="expectedStart"][value="unsure"]')!.checked = true
    root.querySelector<HTMLInputElement>('input[name="referralSources"][value="nearby"]')!.checked = true
  }
  it('電話、生日、Email、預計入學與得知管道都留著，也送得出去', async () => {
    await hydrateWith(fillAll)
    expect([value('#child-name'), value('#child-birthdate'), value('#parent-name'), value('#parent-phone'), value('#parent-email')])
      .toEqual(['小樹', '2024-05-05', '林爸爸', '0955000111', 'lin@example.com'])
    expect(JSON.parse(sessionStorage.getItem('ivy-visit-draft')!)).toMatchObject({
      childBirthdate: '2024-05-05', phone: '0955000111', email: 'lin@example.com', expectedStart: 'unsure', referralSources: ['nearby']
    })
    expect(host.querySelector<HTMLInputElement>('input[value="nearby"]')!.checked).toBe(true)
  })
  it('剛填的優先於分頁暫存；沒填的欄位照舊用暫存補', async () => {
    sessionStorage.setItem('ivy-visit-draft', JSON.stringify(validBooking.draft))
    await hydrateWith((root) => { root.querySelector<HTMLInputElement>('#parent-phone')!.value = '0955000111' })
    expect(value('#parent-phone')).toBe('0955000111')
    expect(value('#child-birthdate')).toBe('2024-03-05')
  })
})

describe('等回應時按上一頁改選別校', () => {
  async function switchWhileSending() {
    let finish!: { resolve: (value: unknown) => void; reject: (error: unknown) => void }
    answers[visitPath] = () => new Promise((resolve, reject) => { finish = { resolve, reject } })
    await mountForm()
    await submit()
    await go('')
    await go('chongde')
    return finish
  }
  it('結果頁、行事曆、期限與轉換都是送出的那一校', async () => {
    const finish = await switchWhileSending()
    finish.resolve({ receipt_id: 'r1', status: 'confirmed', manage_path: '/visit/manage#token=t' })
    await settle()
    expect(result().querySelector('.visit-result-when')!.textContent).toContain('義華校')
    expect(result().querySelector('.calendar')!.textContent).toBe('義華校|2027-01-05')
    expect(host.textContent).not.toContain('崇德校')
    expect(host.querySelector('.visit-page')!.getAttribute('data-campus-key')).toBe('yihua')
    expect(reportBookingLead).toHaveBeenCalledWith('yihua', 'visit_page', 'r1')
  })
  it('失敗時講清楚是哪一校，不叫家長在這一校「選擇其他時段」', async () => {
    const finish = await switchWhileSending()
    finish.reject(apiError(409, 'SLOT_FULL'))
    await settle()
    expect(topError()).toContain('剛才送出的義華校預約沒有完成')
    expect(topError()).toContain('07-392-8366')
    expect(topError()).not.toContain('其他時段')
  })
  it('沒收到回應時不說沒約成：可能已經成立，請家長先確認', async () => {
    const finish = await switchWhileSending()
    finish.reject(new Error('timeout'))
    await settle()
    expect(topError()).toContain('義華校預約沒有收到結果，可能已經約成了')
    expect(topError()).not.toContain('沒有完成')
    expect(topError()).toContain('07-392-8366')
  })
})

describe('系統說先前已經約好', () => {
  it.each(['IDEMPOTENCY_CONFLICT', 'ALREADY_BOOKED'])('%s：不說死有確認信，附該校電話', async (code) => {
    answers[visitPath] = async () => { throw apiError(409, code) }
    await mountForm({ ...validBooking.draft, email: 'a@example.com' })
    await submit()
    expect(topError()).toContain('有留 Email 的話，請用確認信裡的連結；沒有的話')
    expect(topError()).toContain('07-392-8366')
  })
  it('沒開寄信的部署完全不提確認信', async () => {
    configs.yihua = { ...config, parent_email_enabled: false }
    answers[visitPath] = async () => { throw apiError(409, 'ALREADY_BOOKED') }
    await mountForm({ ...validBooking.draft, email: 'a@example.com' })
    await submit()
    expect(topError()).not.toContain('確認信')
  })
  it('這台裝置記得的就是這一場：指到上方的「修改或取消預約」', async () => {
    answers[visitPath] = async () => { throw apiError(409, 'ALREADY_BOOKED') }
    answers[rememberedPath] = async () => booked('2027-01-05')
    await mountForm()
    await submit()
    expect(topError()).toContain('請按上方的「修改或取消預約」')
    expect(hinted.value).toBe(true)
  })
  it('記得的是另一場就不指到那裡', async () => {
    answers[visitPath] = async () => { throw apiError(409, 'ALREADY_BOOKED') }
    answers[rememberedPath] = async () => booked('2027-01-10')
    await mountForm()
    await submit()
    expect(topError()).not.toContain('上方')
  })
  it('要帶第二個孩子：請家長來電，不讓人以為已經登記', async () => {
    answers[visitPath] = async () => { throw apiError(409, 'ALREADY_BOOKED') }
    await mountForm()
    await submit()
    expect(topError()).toContain('要帶另一個孩子一起來，請來電告訴園所')
  })
})

describe('同一台裝置約第二筆', () => {
  it('成功後說明只記住最新一筆，寫出先前那一筆與該校電話', async () => {
    hinted.value = true
    answers[rememberedPath] = async () => booked('2027-01-10', 'chongde')
    await mountForm()
    await submit()
    expect(result().textContent).toContain('只會記住最新的一筆')
    expect(result().textContent).toMatch(/先前約的崇德校 1 月 10 日/)
    expect(result().textContent).toContain('07-349-8880')
    expect(result().textContent).toContain('當時存下的連結或確認信')
    // 先問完才送：查詢的回應可能清掉 cookie。
    expect(calls.findIndex(url => url.endsWith(rememberedPath))).toBeLessThan(calls.findIndex(url => url.endsWith(visitPath)))
  })
  it('沒開寄信的部署：先前那筆也不叫家長找確認信', async () => {
    configs.yihua = { ...config, parent_email_enabled: false }
    hinted.value = true
    answers[rememberedPath] = async () => booked('2027-01-10', 'chongde')
    await mountForm()
    await submit()
    expect(result().textContent).toContain('當時存下的連結；找不到的話')
    expect(result().textContent).not.toContain('確認信')
  })
  it('第一次約、或重送拿回同一筆，都不出現；查不到也照樣送出', async () => {
    await mountForm()
    await submit()
    expect(calls.some(url => url.endsWith(rememberedPath))).toBe(false)
    expect(result().textContent).not.toContain('最新的一筆')
    app!.unmount()
    answers[rememberedPath] = async () => booked('2027-01-05')
    await mountForm()
    await submit()
    expect(result().textContent).not.toContain('最新的一筆')
    app!.unmount()
    answers[rememberedPath] = async () => { throw new Error('offline') }
    await mountForm()
    await submit()
    expect(result()).not.toBeNull()
  })
})

describe('讀取失敗後回選校再點同一校', () => {
  it('參觀方式：重讀設定與場次；又失敗就隔幾秒自己再讀', async () => {
    await mountForm(null)
    configs.yihua = null
    configError.value = new Error('offline')
    await go('')
    refresh.mockImplementation(async () => { pending.value = true; await Promise.resolve(); pending.value = false })
    await go('yihua')
    expect(refresh).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2_000)
    await settle()
    expect(refresh).toHaveBeenCalledTimes(2)
  })
  it('場次：重讀一次；沒有錯誤就不重讀', async () => {
    answers['/public/slots'] = async () => { throw new Error('offline') }
    await mountForm(null)
    expect(host.textContent).toContain('場次暫時無法讀取')
    answers['/public/slots'] = async () => validBooking.slots
    await go('')
    await go('yihua')
    expect(host.textContent).not.toContain('場次暫時無法讀取')
    const before = calls.length
    await go('')
    await go('yihua')
    expect(calls.slice(before).filter(url => url.endsWith('/public/slots'))).toEqual([])
  })
})

describe('加入 Google 日曆', () => {
  const press = async (type: string, init: MouseEventInit = {}) => {
    const button = [...host.querySelectorAll('button')].find(el => el.textContent!.includes('Google 日曆'))!
    button.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }))
    await settle()
  }
  async function mountCalendar() {
    const { default: Actions } = await import('../app/components/VisitCalendarActions.vue')
    host = document.body.appendChild(document.createElement('div'))
    app = createApp({ render: () => h(Actions as Component, { campus: yihua, slot: validBooking.slots[0], uid: 'u' }) })
    app.mount(host)
  }
  it('頁面上沒有帶參觀時間的連結；點擊與中鍵都開新分頁', async () => {
    const open = vi.fn(() => ({ opener: window }))
    vi.stubGlobal('open', open)
    await mountCalendar()
    expect(host.querySelector('a[href*="calendar.google.com"]')).toBeNull()
    await press('click')
    await press('auxclick', { button: 1 })
    expect(open).toHaveBeenCalledTimes(2)
    expect(open.mock.calls[0]).toEqual([expect.stringContaining('https://calendar.google.com/calendar/render?'), '_blank'])
    expect(open.mock.results[0]!.value.opener).toBeNull()
    await press('auxclick', { button: 2 })
    expect(open).toHaveBeenCalledTimes(2)
    expect(host.textContent).not.toContain('沒有打開新視窗')
  })
  it('新視窗被擋：可以改在這一頁開', async () => {
    vi.stubGlobal('open', () => null)
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    await mountCalendar()
    await press('click')
    expect(host.querySelector('[role="status"]')!.textContent).toContain('沒有打開新視窗')
    host.querySelector<HTMLButtonElement>('.visit-calendar-here')!.click()
    expect(assign).toHaveBeenCalledWith(expect.stringContaining('calendar.google.com'))
  })
  it('行程說明提到可以用修改連結', () => {
    expect(visitCalendarEvent(yihua, validBooking.slots[0]!)!.details).toContain('要改期或取消，請用預約時的修改連結，或直接聯絡園所。')
  })
})

describe('寶貝生日', () => {
  const today = '2027-01-01'
  it.each([
    ['2023-05-05', '115 學年度，寶貝就讀小班。'],
    ['2026-12-01', '寶貝 2028 年 12 月 1 日滿 2 歲，之後有名額就可以來上學。'],
    ['2018-01-01', '寶貝已到國小年齡，請再確認一次出生年份；沒填錯就可以照常預約。']
  ])('%s → %s', (value, text) => {
    expect(childBirthdateNote(value, today)).toBe(text)
  })
  it.each(['', '0002-05-05', '2027-02-01', '1950-01-01'])('還沒填好或不合理（%s）時是原本的說明', (value) => {
    expect(childBirthdateNote(value, today)).toBe('依寶貝生日，協助了解適齡班別。')
  })
  it('國小年齡只提醒，不擋預約', async () => {
    await mountForm({ ...validBooking.draft, childBirthdate: '2018-01-01' })
    expect(host.querySelector('#visit-birthdate-hint')!.textContent).toContain('國小年齡')
    await submit()
    expect(result()).not.toBeNull()
  })
  it('打民國年：換算得出來就寫出西元年，換不出來給例子', () => {
    const message = (childBirthdate: string) => validateVisitContact({ parentName: '陳', phone: '0912345678', childName: '小樹', childBirthdate }, today).childBirthdate
    expect(message('0113-05-05')).toBe('請改填西元年，民國 113 年是 2024 年。')
    expect(message('0024-05-05')).toBe('請填西元年，例如民國 113 年是 2024 年。')
    expect(message('1950-05-05')).toContain('年份看起來不太對')
  })
})

describe('手機號碼', () => {
  it.each([
    '+886955000622', '+886 955-000-622', '886955000622', '00886955000622', '+886 (0)955 000 622', '(0955)000-622', '（0955）000－622',
    '0955.000.622', '０９５５．０００．６２２', '＋８８６９５５０００６２２', '\u202D0955-000-622\u202C', '\u200E0955000622\uFEFF'
  ])('%s 收成 09 開頭的十碼', (phone) => {
    expect(normalizeVisitPhone(phone)).toBe('0955000622')
  })
  it.each(['+88673928366', '+81955000622', '8869550006', '0955/000/622'])('%s 仍然不收', (phone) => {
    expect(validateVisitContact({ parentName: '陳', phone }).phone).toBeTruthy()
  })
  it('欄位放得下貼上的國際格式', async () => {
    await mountForm(null)
    expect(Number(host.querySelector('#parent-phone')!.getAttribute('maxlength'))).toBeGreaterThanOrEqual('+886 (0)955-000-622'.length)
  })
})

describe('沒有適合的時間', () => {
  it('有場次時也給該校電話；沒有場次時已經有致電鈕，不重複', async () => {
    await mountForm(null)
    const note = host.querySelector('.visit-other-time')!
    expect(note.textContent).toBe('沒有適合的時間？請來電 07-392-8366 另約。')
    expect(note.querySelector('a')!.getAttribute('href')).toBe('tel:073928366')
    app!.unmount()
    answers['/public/slots'] = async () => []
    await mountForm(null)
    expect(host.querySelector('.visit-other-time')).toBeNull()
  })
})

describe('頁名', () => {
  it('各校預約頁的 h1 有校名，伺服器輸出就有', async () => {
    expect(await renderToString(await makeApp(createSSRApp))).toMatch(/<h1[^>]*>(?:<!--\[-->)?預約參觀義華校/)
  })
  it('選校頁照舊', async () => {
    formProps.routeCampus = ''
    await mountForm(null)
    expect(host.querySelector('h1')!.textContent).toBe('帶著好奇來校園走走')
  })
})

describe('機器人驗證延後載入', () => {
  let near: ((entries: { isIntersecting: boolean }[]) => void) | undefined
  const scripts = () => document.head.querySelectorAll('inert-script').length
  beforeEach(() => {
    near = undefined
    configs.yihua = { ...config, turnstile_site_key: '0x4AAAAAAA' }
    vi.stubGlobal('IntersectionObserver', class { constructor(callback: typeof near) { near = callback } observe() {} disconnect() {} })
    const createElement = Document.prototype.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => createElement(tag === 'script' ? 'inert-script' : tag)) as typeof document.createElement)
  })
  afterEach(() => { vi.mocked(document.createElement).mockRestore() })

  it('只打開頁面不載入；碰了表單才載，只載一次', async () => {
    await mountForm(null)
    expect(scripts()).toBe(0)
    near!([{ isIntersecting: false }])
    await settle()
    expect(scripts()).toBe(0)
    for (const type of ['focusin', 'change', 'click']) host.querySelector('#child-name')!.dispatchEvent(new Event(type, { bubbles: true }))
    await settle()
    expect(scripts()).toBe(1)
  })
  it('捲到驗證框附近就載入', async () => {
    await mountForm(null)
    near!([{ isIntersecting: true }])
    await settle()
    expect(scripts()).toBe(1)
  })
  it('送單前的等待中換校：已經通過的驗證照樣帶去', async () => {
    let bodies: Record<string, unknown>[] = []
    let answer!: (value: unknown) => void
    hinted.value = true
    ;(window as unknown as Record<string, unknown>).turnstile = { render: (_el: Element, options: { callback: (token: string) => void }) => { options.callback('token-1'); return 'w' }, reset() {}, remove() {} }
    const send = $fetch as unknown as (url: string, options?: { body?: Record<string, unknown> }) => Promise<unknown>
    vi.stubGlobal('$fetch', (url: string, options?: { body?: Record<string, unknown> }) => {
      if (url.endsWith(rememberedPath)) return new Promise((resolve) => { answer = resolve })
      if (url.endsWith(visitPath)) bodies = [...bodies, options!.body!]
      return send(url, options)
    })
    await mountForm()
    host.querySelector('form')!.dispatchEvent(new Event('focusin'))
    await settle()
    await submit()
    await go('chongde')
    answer(undefined)
    await settle()
    delete (window as unknown as Record<string, unknown>).turnstile
    expect(bodies).toEqual([expect.objectContaining({ campus_key: 'yihua', slot_id: 'slot-1', turnstile_token: 'token-1' })])
  })
  it('都沒發生就按送出：補載，並請家長完成驗證後再按', async () => {
    await mountForm()
    expect(scripts()).toBe(0)
    await submit()
    expect(scripts()).toBe(1)
    expect(host.querySelector('.visit-turnstile [role="alert"]')!.textContent).toContain('再按一次「確認預約」')
  })
  it('瀏覽器沒有 IntersectionObserver 就照舊馬上載入', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    await mountForm(null)
    expect(scripts()).toBe(1)
  })
})

describe('稱呼', () => {
  it('預約流程的文字用「您」', async () => {
    expect(validateVisitContact({ parentName: '', phone: '0912345678' }).parentName).toContain('怎麼稱呼您')
    await mountForm()
    expect(host.textContent).not.toContain('你')
    await submit()
    expect(result().textContent).not.toContain('你')
    expect(result().textContent).toContain('請按「複製連結」，貼到 LINE 或記事本存好')
  })
})
