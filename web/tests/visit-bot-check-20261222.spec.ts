// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch, type App, type Component } from 'vue'
import type { TurnstileApi, TurnstileRenderOptions } from '../app/utils/turnstile'
import { resetTurnstileLoader, TURNSTILE_SLOW_MS } from '../app/utils/turnstile'
import { validBooking } from './visit-form-mount'

// 2026-12-22：機器人驗證沒過時，畫面原本從送出鈕跳回表單最上方（390 寬實測捲掉 1,870–1,999px），只寫
// 「請先完成下方的機器人驗證」，驗證框卻在兩千多 px 以下。10-12 已替「原樣再按一次就好」的失敗修過同一件事，
// 這一種漏了。整個表單真的掛起來測，不比對原始碼字串。
vi.stubGlobal('computed', computed)
vi.stubGlobal('ref', ref)
vi.stubGlobal('reactive', reactive)
vi.stubGlobal('watch', watch)
vi.stubGlobal('nextTick', nextTick)
vi.stubGlobal('onMounted', onMounted)
vi.stubGlobal('onBeforeUnmount', onBeforeUnmount)
vi.stubGlobal('useState', <T>(_key: string, init: () => T) => ref(init()))
vi.stubGlobal('useRouter', () => ({ push: vi.fn(), replace: vi.fn(), currentRoute: ref({ fullPath: '/visit/yihua' }) }))
vi.stubGlobal('useNuxtApp', () => ({ payload: { data: {} } }))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { telemetryEnabled: false, lineLiffId: '' } }))
vi.stubGlobal('useRememberedCampus', () => ({ recall: () => null, remember: () => {} }))

const config = {
  campus_key: 'yihua', mode: 'slots', version: 3, line_url: null, phone: null, external_url: null, message: null,
  parent_email_enabled: true, turnstile_site_key: '0x4AAAAAAA', privacy_notice: null
}
const bookingConfig = ref<Record<string, unknown>>(config)
const refreshConfig = vi.fn(async () => {})
vi.stubGlobal('useCampusBooking', () => ({ data: bookingConfig, pending: ref(false), error: ref(null), refresh: refreshConfig }))

const Stub = defineComponent({ inheritAttrs: false, render: () => h('span') })
const other = { key: 'renwu', name: '仁武校', address: '高雄市仁武區', district: '仁武區', phone: '07-375-7081', image: 'renwu-enhanced-v1' }
const routeCampus = ref('yihua')
const campus = { key: 'yihua', name: '義華校', address: '高雄市三民區義華路 68 號', district: '三民區', phone: '07-392-8366', image: 'yihua-exterior-v2' }

let app: App | undefined
let host: HTMLElement
let submissions: unknown[]
let submit: () => Promise<unknown>

/** 假的 Turnstile：把元件的 callback 留下來，由測試決定驗證過了、失敗或一直沒回應。 */
function fakeTurnstile() {
  const widgets: TurnstileRenderOptions[] = []
  const api: TurnstileApi = {
    render: vi.fn((_host, options) => { widgets.push(options); return `widget-${widgets.length}` }),
    reset: vi.fn(),
    remove: vi.fn()
  }
  return { api, widgets, last: () => widgets.at(-1)! }
}
// happy-dom 不載外部腳本，會立刻替 <script src> 補一個 error 事件：換成不會動的元素，載入結果由測試派送。
const createElement = document.createElement.bind(document)
vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) =>
  tag === 'script' ? createElement('inert-script') : createElement(tag, options)) as typeof document.createElement)
const turnstileScripts = () => [...document.head.querySelectorAll('inert-script')]
const settle = async () => { for (let i = 0; i < 6; i++) { await Promise.resolve(); await nextTick() } }

async function mountFilledForm() {
  // 只認 VisitForm 的預約欄位與場次；日期場次由暫存還原，和家長重新整理後的狀態相同。
  sessionStorage.setItem('ivy-visit-draft', JSON.stringify(validBooking.draft))
  const { default: VisitForm } = await import('../app/components/VisitForm.vue')
  host = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(VisitForm as Component, { booking: {}, campuses: [campus, other], routeCampus: routeCampus.value, policyPath: null }) })
  for (const name of ['ResponsivePicture', 'NuxtLink', 'VisitRememberedNotice', 'VisitDatePicker', 'PrivacyNoticeDialog', 'VisitCalendarActions', 'VisitLineNotify']) app.component(name, Stub)
  app.mount(host)
  await settle()
  // 2027-01-01 起家長碰了表單才載入驗證；什麼時候載入另見 visit-form-20270101.spec.ts。
  host.querySelector('form')!.dispatchEvent(new Event('focusin'))
  await settle()
}
const pressSubmit = async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle() }
const botCheck = () => host.querySelector('.visit-turnstile')!
const notice = () => botCheck().querySelector('[role="alert"]')?.textContent ?? ''
const topError = () => host.querySelector('.visit-submit-error')
const submitButton = () => host.querySelector<HTMLButtonElement>('.visit-submit-row button[type="submit"]')!
const reloadButton = () => [...botCheck().querySelectorAll('button')].find((button) => button.textContent === '重新載入驗證')

beforeEach(() => {
  bookingConfig.value = config
  refreshConfig.mockReset().mockResolvedValue(undefined)
  routeCampus.value = 'yihua'
  vi.useFakeTimers({ now: new Date('2026-12-22T02:00:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  submissions = []
  submit = async () => ({ receipt_id: 'r1', status: 'confirmed', manage_path: null, line_notify: null })
  vi.stubGlobal('$fetch', vi.fn(async (url: string, options?: { body?: unknown }) => {
    if (url.endsWith('/public/slots')) return validBooking.slots
    if (url.endsWith('/public/visit-requests')) { submissions.push(options?.body); return submit() }
    throw new Error(`測試沒準備 ${url}`)
  }))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => {
  app?.unmount()
  app = undefined
  document.body.innerHTML = ''
  document.head.innerHTML = ''
  sessionStorage.clear()
  delete (window as { turnstile?: TurnstileApi }).turnstile
  resetTurnstileLoader()
  vi.useRealTimers()
})

describe('機器人驗證還沒過就按送出', () => {
  it('腳本還沒回來：說明寫在驗證框旁、附該校電話，焦點留在送出鈕，不跳到表單頂端，也不送出', async () => {
    await mountFilledForm()
    await pressSubmit()
    expect(topError()).toBeNull()
    // Managed 模式有疑慮時會出現要自己勾的方框：不能只叫家長等（2026-12-22 審查）。
    expect(notice()).toContain('機器人驗證還沒完成')
    expect(notice()).toContain('有方框時請先勾選')
    expect(notice()).toContain('再按一次「確認預約」')
    expect(notice()).toContain('07-392-8366')
    expect(document.activeElement).toBe(submitButton())
    // 還在載入，不叫人重新載入。
    expect(reloadButton()).toBeUndefined()
    expect(submissions).toEqual([])
  })

  it('驗證過了再按就送出，說明收掉', async () => {
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    await mountFilledForm()
    await pressSubmit()
    expect(notice()).toContain('還沒完成')
    turnstile.last().callback!('token-1')
    await settle()
    // 已經打勾就不能還寫「還沒完成」。
    expect(notice()).toBe('機器人驗證完成了，請再按一次「確認預約」。')
    await pressSubmit()
    expect(submissions).toHaveLength(1)
    expect(submissions[0]).toMatchObject({ turnstile_token: 'token-1' })
    expect(host.querySelector('#booking-result')).not.toBeNull()
  })

  it('再按一次還是沒過：說明換成新的一段，讀屏才會再念一次', async () => {
    await mountFilledForm()
    await pressSubmit()
    const first = botCheck().querySelector('[role="alert"]')
    await pressSubmit()
    const second = botCheck().querySelector('[role="alert"]')
    expect(second).not.toBeNull()
    expect(second).not.toBe(first)
  })

  it('換到另一校：上一校的說明不留在新表單上', async () => {
    await mountFilledForm()
    await pressSubmit()
    expect(notice()).not.toBe('')
    routeCampus.value = 'renwu'
    await settle()
    expect(host.textContent).toContain('仁武校')
    expect(notice()).toBe('')
  })

  it('驗證過了但場次剛額滿：驗證說明收掉，焦點在上面的錯誤，不搶回送出鈕', async () => {
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    submit = async () => { throw { data: { detail: { code: 'SLOT_FULL' } }, response: { status: 409 } } }
    await mountFilledForm()
    await pressSubmit()
    turnstile.last().callback!('token-1')
    await settle()
    await pressSubmit()
    expect(submissions).toHaveLength(1)
    expect(notice()).toBe('')
    expect(topError()).not.toBeNull()
    expect(document.activeElement).toBe(topError())
  })

  it('元件回報驗證失敗：給「重新載入驗證」，按了重新渲染元件，不必重新整理頁面', async () => {
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    await mountFilledForm()
    turnstile.last()['error-callback']!()
    await settle()
    // Turnstile 會自己重試：家長還沒按送出時不先跳錯誤。
    expect(notice()).toBe('')
    await pressSubmit()
    expect(topError()).toBeNull()
    expect(notice()).toContain('機器人驗證沒有成功')
    expect(notice()).toContain('07-392-8366')
    reloadButton()!.focus()
    reloadButton()!.click()
    await settle()
    expect(turnstile.api.remove).toHaveBeenCalledWith('widget-1')
    expect(turnstile.widgets).toHaveLength(2)
    expect(reloadButton()).toBeUndefined()
    // 按鈕消失後焦點留在驗證區（送出鈕可能是停用的，例如沒有場次），不掉到頁首。
    expect(document.activeElement).toBe(botCheck())
  })

  it('自己重試成功後又被伺服器退回：不再叫人重新載入', async () => {
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    submit = async () => { throw { data: { detail: { code: 'BOT_CHECK_FAILED' } }, response: { status: 400 } } }
    await mountFilledForm()
    turnstile.last()['error-callback']!()
    turnstile.last().callback!('token-1')
    await settle()
    await pressSubmit()
    expect(notice()).toContain('機器人驗證沒有通過')
    expect(reloadButton()).toBeUndefined()
  })
})

describe('驗證腳本載入失敗', () => {
  it('不等按送出就說明，「重新載入驗證」會重抓腳本，成功後說明收掉', async () => {
    await mountFilledForm()
    turnstileScripts()[0]!.dispatchEvent(new Event('error'))
    await settle()
    expect(notice()).toContain('機器人驗證載入失敗')
    expect(notice()).toContain('07-392-8366')
    await pressSubmit()
    expect(topError()).toBeNull()
    expect(document.activeElement).toBe(submitButton())

    reloadButton()!.click()
    await settle()
    expect(turnstileScripts()).toHaveLength(1)
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    turnstileScripts()[0]!.dispatchEvent(new Event('load'))
    await settle()
    turnstile.last().callback!('token-2')
    await settle()
    await pressSubmit()
    expect(submissions[0]).toMatchObject({ turnstile_token: 'token-2' })
  })

  it('太久沒有回應：先說載入失敗、給按鈕；腳本晚到時自動接上，不必按', async () => {
    await mountFilledForm()
    vi.advanceTimersByTime(TURNSTILE_SLOW_MS)
    await settle()
    expect(notice()).toContain('機器人驗證載入失敗')
    expect(reloadButton()).toBeDefined()
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    turnstileScripts()[0]!.dispatchEvent(new Event('load'))
    await settle()
    expect(turnstile.widgets).toHaveLength(1)
    expect(notice()).toBe('')
    expect(reloadButton()).toBeUndefined()
  })

  it('太久沒有回應時按「重新載入驗證」：換一支新腳本，兩支都到也只渲染一次', async () => {
    await mountFilledForm()
    const stuck = turnstileScripts()[0]!
    vi.advanceTimersByTime(TURNSTILE_SLOW_MS)
    await settle()
    reloadButton()!.click()
    await settle()
    expect(turnstileScripts()).toHaveLength(1)
    const fresh = turnstileScripts()[0]!
    expect(fresh).not.toBe(stuck)
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    stuck.dispatchEvent(new Event('load'))
    fresh.dispatchEvent(new Event('load'))
    await settle()
    expect(turnstile.widgets).toHaveLength(1)
  })

  it('載入失敗時按送出：說明早就在畫面上，也要換新的一段讓讀屏再念', async () => {
    await mountFilledForm()
    turnstileScripts()[0]!.dispatchEvent(new Event('error'))
    await settle()
    const first = botCheck().querySelector('[role="alert"]')
    await pressSubmit()
    expect(botCheck().querySelector('[role="alert"]')).not.toBe(first)
  })
})

describe('伺服器退回 BOT_CHECK_FAILED', () => {
  // 後台剛設好 Turnstile 金鑰、頁面還是舊設定：驗證框根本不在畫面上，說明只寫在驗證框旁就等於沒說（2026-12-22 審查）。
  it('這一頁沒有驗證框：照舊寫在表單上方，並重讀設定讓驗證框出現', async () => {
    bookingConfig.value = { ...config, turnstile_site_key: null }
    refreshConfig.mockImplementation(async () => { bookingConfig.value = config })
    submit = async () => { throw { data: { detail: { code: 'BOT_CHECK_FAILED', message: '請完成機器人驗證後再送出' } }, response: { status: 400 } } }
    await mountFilledForm()
    expect(host.querySelector('.visit-turnstile')).toBeNull()
    await pressSubmit()
    expect(submissions).toHaveLength(1)
    expect(topError()?.textContent).toContain('請完成機器人驗證後再送出')
    expect(document.activeElement).toBe(topError())
    expect(refreshConfig).toHaveBeenCalled()
    expect(host.querySelector('.visit-turnstile')).not.toBeNull()
  })

  it('說明一樣寫在驗證框旁；重新驗證完成後改成提醒再按一次', async () => {
    const turnstile = fakeTurnstile()
    ;(window as { turnstile?: TurnstileApi }).turnstile = turnstile.api
    submit = async () => { throw { data: { detail: { code: 'BOT_CHECK_FAILED', message: '請完成機器人驗證後再送出' } }, response: { status: 400 } } }
    await mountFilledForm()
    turnstile.last().callback!('used-token')
    await settle()
    await pressSubmit()
    expect(submissions).toHaveLength(1)
    expect(topError()).toBeNull()
    expect(turnstile.api.reset).toHaveBeenCalledWith('widget-1')
    expect(document.activeElement).toBe(submitButton())
    expect(notice()).toContain('機器人驗證沒有通過')
    turnstile.last().callback!('fresh-token')
    await settle()
    expect(notice()).toBe('機器人驗證完成了，請再按一次「確認預約」。')
  })
})
