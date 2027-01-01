// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, Suspense, watch, type App, type Component } from 'vue'
import Manage from '../app/pages/visit/manage.vue'
import Notice from '../app/components/VisitRememberedNotice.vue'
import { manageUnsettled } from '../app/utils/parent-visit'

// 2027-01-01 管理參觀預約與「這台裝置記住的預約」：登入過期後重新開啟、斷線時留在原地、共用裝置登出。
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const Stub = defineComponent({ render: () => null })
const SlotPicker = defineComponent({
  props: ['modelValue'], emits: ['update:modelValue'],
  setup: (_, { emit }) => () => h('button', { type: 'button', class: 'pick-day', onClick: () => emit('update:modelValue', '2027-01-20') }, '20')
})
const hinted = ref(false)
const route = { path: '/visit/manage', query: {}, hash: '' }
for (const [name, value] of Object.entries({ computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch })) vi.stubGlobal(name, value)

const record = {
  id: 'visit-1', campus_key: 'yihua', status: 'confirmed', parent_name: '王媽媽', phone: '0999000001', email: 'wang@example.com',
  child_name: '小安', child_birthdate: '2022-05-01', version: 3, can_edit: true, can_cancel: true, can_reschedule: true,
  campus_name: '義華校', campus_active: true, campus_phone: '07-3928366', change_deadline: '2027-01-14T02:00:00Z', change_deadline_hours: 24,
  slot: { id: 'slot-0', slot_date: '2027-01-15', start_time: '10:00:00', end_time: '11:00:00' }
}
const booked = { campus_key: 'yihua', campus_name: '義華校', slot_date: '2027-01-15', start_time: '10:00:00', end_time: '11:00:00', day_closed: false, can_modify: true, campus_phone: '07-3928366' }
const newSlot = { id: 'slot-9', slot_date: '2027-01-20', start_time: '10:00:00', end_time: '11:00:00', remaining: 2 }
const http = (status: number, code = '') => ({ response: { status }, data: { detail: { code } } })
const offline = new TypeError('Failed to fetch')

let app: App | undefined
let host: HTMLElement
let answers: Record<string, () => unknown>
let calls: { path: string; options: Record<string, unknown> }[]
const settle = async () => { for (let i = 0; i < 15; i++) { await Promise.resolve(); await nextTick() } }

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-02T02:00:00Z'), toFake: ['Date'] })
  hinted.value = false
  calls = []
  answers = { 'GET /visit-manage/me': () => record, 'GET /visit-remembered': () => booked, 'GET /slots': () => [newSlot] }
  vi.stubGlobal('usePublishedSite', async () => ({ data: ref(null) }))
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useRouter', () => ({ replace: () => { window.location.hash = '' } }))
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('useState', () => hinted)
  vi.stubGlobal('$fetch', vi.fn(async (url: string, options: Record<string, unknown> = {}) => {
    const path = `${options.method ?? 'GET'} ${url.replace('/api/website/v1/public', '')}`
    calls.push({ path, options })
    const answer = answers[path]
    if (!answer) throw new Error(`測試沒準備 ${path}`)
    return answer()
  }))
})
function unmount() {
  app?.unmount()
  app = undefined
  document.body.innerHTML = ''
}
afterEach(() => {
  unmount()
  sessionStorage.clear()
  window.location.hash = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function mount(component: Component, props = {}) {
  host = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(Suspense, null, { default: () => h(component, props) }) })
  for (const name of ['NuxtLink', 'SiteHeader', 'SiteFooter', 'VisitCalendarActions', 'VisitLineNotify']) app.component(name, Stub)
  app.component('VisitDatePicker', SlotPicker)
  app.component('VisitRememberedNotice', Notice)
  app.mount(host)
  await settle()
}
const open = (hash = '') => { window.location.hash = hash; return mount(Manage) }
const fail = (error: unknown) => () => { throw error }
const button = (label: string) => [...host.querySelectorAll('button')].find(el => el.textContent?.trim() === label)
async function press(label: string) {
  button(label)!.focus()
  button(label)!.click()
  await settle()
}
async function fill(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(selector)!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}
const submit = async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await settle() }

describe('沒有登入時用這台裝置記住的預約（#6）', () => {
  it('直接打開管理頁：顯示記住的預約並能重新開啟，不叫家長找連結', async () => {
    hinted.value = true
    answers['GET /visit-manage/me'] = fail(http(401))
    await open()
    expect(host.textContent).toContain('這台裝置記得您的預約')
    expect(host.textContent).toContain('您已預約義華校參觀')
    expect(host.textContent).not.toContain('這一頁要從園所傳給您的')
    expect(button('修改或取消預約')).toBeTruthy()
  })
  it('重新開啟時連結已失效：不再說按下面的按鈕，改說怎麼辦', async () => {
    hinted.value = true
    answers['GET /visit-manage/me'] = fail(http(401))
    answers['POST /visit-remembered/open'] = fail(http(401))
    await open()
    await press('修改或取消預約')
    expect(host.textContent).toContain('這筆預約的連結已失效')
    expect(host.textContent).not.toContain('這台裝置記得您的預約')
    expect(host.textContent).toContain('請直接聯絡園所')
  })
  it('沒有記住的預約：說明連結從哪來，不打記住預約的 API', async () => {
    answers['GET /visit-manage/me'] = fail(http(401))
    await open()
    expect(host.textContent).toContain('這一頁要從園所傳給您的')
    expect(calls.map(call => call.path)).toEqual(['GET /visit-manage/me'])
  })
  it('頁面開太久才按取消：寫明沒有完成，並能重新開啟', async () => {
    hinted.value = true
    answers['POST /visit-manage/cancel'] = fail(http(401))
    await open()
    await press('取消預約')
    await press('確認取消預約')
    expect(host.querySelector('.parent-visit-error')!.textContent).toBe('登入時間已到，這次取消沒有完成。')
    expect(button('修改或取消預約')).toBeTruthy()
    expect(host.textContent).not.toContain('0999000001')
  })
  it('改場次遇到登入過期、又沒有記住的預約：寫明沒有完成與怎麼辦', async () => {
    answers['POST /visit-manage/reschedule'] = fail(http(401))
    await open()
    await press('改場次')
    await press('20')
    host.querySelector<HTMLInputElement>('input[name="newSlotId"]')!.click()
    await settle()
    await submit()
    expect(host.textContent).toContain('這次改場次沒有完成')
    expect(host.textContent).toContain('請用修改連結重新開啟再操作一次')
  })
})

describe('斷線與伺服器暫時出錯：留在按下去的地方（#20）', () => {
  it('取消失敗：面板不收、說明與電話在面板裡、焦點回到按鈕，再按一次就送出', async () => {
    await open()
    await press('取消預約')
    for (const error of [offline, http(503)]) {
      answers['POST /visit-manage/cancel'] = fail(error)
      await press('確認取消預約')
      const panel = host.querySelector('section.parent-visit-confirm')!
      expect(panel.querySelector('[role="alert"]')!.textContent).toContain('請直接再按一次')
      expect(panel.querySelector('a[href="tel:07-3928366"]')).not.toBeNull()
      expect(document.activeElement).toBe(button('確認取消預約'))
      expect(host.textContent).not.toContain('重新載入確認')
    }
    answers['POST /visit-manage/cancel'] = () => ({ ...record, status: 'cancelled', can_cancel: false, can_edit: false, can_reschedule: false })
    await press('確認取消預約')
    expect(host.textContent).toContain('預約已取消，原時段已釋出')
  })
  it('改場次失敗：選好的日期與場次還在', async () => {
    answers['POST /visit-manage/reschedule'] = fail(offline)
    await open()
    await press('改場次')
    await press('20')
    host.querySelector<HTMLInputElement>('input[name="newSlotId"]')!.click()
    await settle()
    await submit()
    expect(host.querySelector('form.parent-visit-reschedule .parent-visit-retry')).not.toBeNull()
    expect(host.querySelector<HTMLInputElement>('input[name="newSlotId"]')!.checked).toBe(true)
    expect(document.activeElement).toBe(button('確認改到這個場次'))
  })
  it('修改資料失敗：填好的內容還在；收起面板後說明也收掉', async () => {
    answers['PATCH /visit-manage/me'] = fail(http(502))
    await open()
    await press('修改資料')
    await fill('input[autocomplete="name"]', '王爸爸')
    await submit()
    expect(host.querySelector('form.parent-visit-edit .parent-visit-retry')).not.toBeNull()
    expect(host.querySelector<HTMLInputElement>('input[autocomplete="name"]')!.value).toBe('王爸爸')
    expect(document.activeElement).toBe(button('儲存修改'))
    await press('返回預約')
    expect(host.textContent).not.toContain('請直接再按一次')
  })
})

describe('沒收到結果的事，重新整理後也記得', () => {
  it('第二筆的連結沒開成功就重新整理：不顯示上一筆的登入（#21）', async () => {
    answers['POST /visit-manage/exchange'] = fail(offline)
    await open('#token=second')
    expect(host.textContent).toContain('重新載入預約')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('second')
    unmount()
    calls = []
    await open()
    expect(calls).toEqual([])
    expect(host.textContent).toContain('剛才的修改連結沒有開成功，請重新點開那條連結')
    unmount()
    answers['POST /visit-manage/exchange'] = () => record
    await open('#token=second')
    expect(host.textContent).toContain('預約成功')
    expect(manageUnsettled()).toBeNull()
  })
  it('連結已失效（401）不算沒開成功', async () => {
    answers['POST /visit-manage/exchange'] = fail(http(401, 'TOKEN_INVALID'))
    await open('#token=old')
    expect(host.textContent).toContain('管理連結已失效')
    expect(manageUnsettled()).toBeNull()
  })
  it('從記住的預約重新開啟後，管理頁照常讀取', async () => {
    vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    sessionStorage.setItem('ivy-visit-manage-unsettled', 'link')
    hinted.value = true
    answers['POST /visit-remembered/open'] = () => record
    await open()
    await press('修改或取消預約')
    expect(window.location.assign).toHaveBeenCalledWith('/visit/manage')
    expect(manageUnsettled()).toBeNull()
  })
  it('取消送出後回應中斷、登入已撤銷：說很可能已經取消，不說連結失效（#22）', async () => {
    answers['POST /visit-manage/cancel'] = fail(offline)
    await open()
    await press('取消預約')
    await press('確認取消預約')
    answers['POST /visit-manage/cancel'] = fail(http(401))
    await press('確認取消預約')
    expect(host.textContent).toContain('很可能已經取消')
    expect(host.textContent).toContain('取消通知信')
    expect(host.textContent).not.toContain('沒有完成')
    unmount()
    // 重新整理也一樣。
    answers['GET /visit-manage/me'] = fail(http(401))
    await open()
    expect(host.textContent).toContain('很可能已經取消')
  })
  it('取消其實沒送到、登入又過期：預約還在就叫家長重新開啟再取消，不只說很可能已經取消', async () => {
    hinted.value = true
    answers['POST /visit-manage/cancel'] = fail(offline)
    await open()
    await press('取消預約')
    await press('確認取消預約')
    answers['POST /visit-manage/cancel'] = fail(http(401))
    await press('確認取消預約')
    expect(host.textContent).toContain('您已預約義華校參觀')
    expect(host.textContent).toContain('表示還沒有取消成功')
    expect(host.textContent).not.toContain('按下面的按鈕就能重新開啟')
  })
  it('取消被伺服器明確擋下：不留記號', async () => {
    answers['POST /visit-manage/cancel'] = fail(http(429))
    await open()
    await press('取消預約')
    await press('確認取消預約')
    expect(manageUnsettled()).toBeNull()
    expect(button('確認取消預約')).toBeTruthy()
  })
})

describe('修改資料的錯誤（#23、#56）', () => {
  it('錯誤連到欄位並播報；改那一欄就收掉那一欄', async () => {
    await open()
    await press('修改資料')
    await fill('input[autocomplete="name"]', '')
    await fill('input[type="tel"]', '12')
    await submit()
    const name = host.querySelector<HTMLInputElement>('input[autocomplete="name"]')!
    const phone = host.querySelector<HTMLInputElement>('input[type="tel"]')!
    for (const input of [name, phone]) {
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).not.toBe('')
    }
    expect(host.querySelector('form [role="alert"]')!.textContent).toContain('請確認標示的欄位')
    expect(document.activeElement).toBe(name)
    await fill('input[autocomplete="name"]', '王')
    expect(name.getAttribute('aria-invalid')).toBe('false')
    expect(phone.getAttribute('aria-invalid')).toBe('true')
    await fill('input[type="tel"]', '0911222333')
    expect(host.querySelector('form [role="alert"]')).toBeNull()
  })
  it('後端擋下的欄位改過之後，頁首的說明一起收掉', async () => {
    answers['PATCH /visit-manage/me'] = fail({ response: { status: 422 }, data: { detail: [{ loc: ['body', 'email'], msg: 'x', type: 'value_error' }] } })
    await open()
    await press('修改資料')
    await fill('input[type="email"]', 'a@example.com')
    await submit()
    expect(host.textContent).toContain('有幾個欄位需要修正')
    await fill('input[type="email"]', 'b@example.com')
    expect(host.textContent).not.toContain('有幾個欄位需要修正')
  })
})

describe('版面與共用裝置', () => {
  it('操作在場次正下方，行事曆與家長資料在後面（#111）', () => {
    const page = read('../app/pages/visit/manage.vue')
    const order = ['parent-visit-when', 'ref="actions"', 'parent-visit-edit"', '<VisitCalendarActions', '<dt>家長稱呼'].map(text => page.indexOf(text))
    expect(order.every(index => index > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })
  it('結束並清除登入：畫面不留資料、不再查記住的預約；失敗時說明在按鈕旁（#19）', async () => {
    hinted.value = true
    await open()
    answers['DELETE /visit-manage/session'] = fail(offline)
    await press('結束並清除這台裝置的登入')
    expect(host.querySelector('.parent-visit-end [role="alert"]')!.textContent).toContain('清不掉')
    expect(document.activeElement).toBe(button('結束並清除這台裝置的登入'))
    answers['DELETE /visit-manage/session'] = () => undefined
    await press('結束並清除這台裝置的登入')
    expect(host.textContent).toContain('已清除這台裝置的登入')
    expect(host.textContent).not.toContain('王媽媽')
    expect(calls.map(call => call.path)).not.toContain('GET /visit-remembered')
  })
})

describe('「您已預約」提示列', () => {
  beforeEach(() => { hinted.value = true })
  it('當天停課：不寫照常參觀，請家長改時間或取消（#18）', async () => {
    answers['GET /visit-remembered'] = () => ({ ...booked, day_closed: true })
    await mount(Notice)
    expect(host.textContent).toContain('當天停課')
    expect(host.textContent).toContain('請改時間或取消')
    expect(host.textContent).not.toContain('您已預約義華校參觀')
  })
  it('過了線上修改期限：按鈕是「查看預約」並附該校電話（#26）', async () => {
    answers['GET /visit-remembered'] = () => ({ ...booked, can_modify: false })
    await mount(Notice)
    expect(button('查看預約')).toBeTruthy()
    expect(button('修改或取消預約')).toBeUndefined()
    expect(host.querySelector('a[href="tel:07-3928366"]')).not.toBeNull()
  })
  it('舊版 API 沒有新欄位：照原本顯示', async () => {
    const { day_closed: _closed, can_modify: _modify, campus_phone: _phone, ...old } = booked
    answers['GET /visit-remembered'] = () => old
    await mount(Notice)
    expect(host.textContent).toContain('您已預約義華校參觀')
    expect(button('修改或取消預約')).toBeTruthy()
  })
  it('開啟中寫在按鈕上；三個請求都有 15 秒期限、不自動重試（#30）', async () => {
    let finish!: (error: unknown) => void
    answers['POST /visit-remembered/open'] = () => new Promise((_, reject) => { finish = reject })
    await mount(Notice)
    await press('修改或取消預約')
    expect(button('開啟中…')!.disabled).toBe(true)
    finish(offline)
    await settle()
    expect(button('修改或取消預約')!.disabled).toBe(false)
    answers['DELETE /visit-remembered'] = () => undefined
    await press('不是我的預約')
    expect(calls).toHaveLength(3)
    for (const call of calls) expect(call.options).toMatchObject({ timeout: 15000, retry: 0, headers: { 'X-Ivy-Parent': '1' } })
  })
})

it('管理頁的說明一律稱呼「您」（#114）', () => {
  for (const path of ['../app/pages/visit/manage.vue', '../app/composables/useParentVisit.ts', '../app/components/VisitRememberedNotice.vue']) {
    expect(read(path).match(/.*你.*/g) ?? []).toEqual([])
  }
})
