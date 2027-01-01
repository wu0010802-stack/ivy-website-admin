// Meta 廣告活動（2026-11-29，docs/specs/2026-11-29-meta-ad-campaigns-design.md）：活動表、更新、提醒，
// 以及廣告成效分頁在 Meta 花費改自動後的手填清單。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ElSelect } from 'element-plus'
import AdsTab from '../components/admissions/ads/AdsTab.vue'
import AdSpendDialog from '../components/admissions/ads/AdSpendDialog.vue'
import MetaCampaignsSection from '../components/admissions/ads/MetaCampaignsSection.vue'
import { dayText, hasLeads, lastSyncedAt, periodText, statusText, tokenNotice } from '../admissions/metaCampaignFormat'
import type { AdRoi, MetaAdAccount, MetaCampaign, MetaCampaigns } from '../api/types'
import { notifyWarning } from '../composables/notify'
import { cleanup, mockGet, mockPost, mountWith } from './admissionsTestKit'

vi.mock('../composables/notify', () => ({ notifyError: vi.fn(), notifyWarning: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.mocked(notifyWarning).mockClear()
})

const PATH = '/admin/admissions/meta-campaigns'
const NOW = '2026-11-29T20:50:00+08:00'

const campaign = (changes: Partial<MetaCampaign> = {}): MetaCampaign => ({
  campaign_id: 'c1', account_id: 'a1', name: '1219假日參觀日_名單_即時表單', objective: 'OUTCOME_LEADS', status: 'ACTIVE', active: true,
  started_on: '2026-11-27', ended_on: null, scheduled_end_on: '2026-12-19',
  spend: 1516, impressions: 8200, link_clicks: 96, leads: 4, converted: 3, completed: 2, deposited: 1,
  cost_per_lead: 379, cost_per_completed: 758, cost_per_deposit: 1516, ...changes,
})
const account = (changes: Partial<MetaAdAccount> = {}): MetaAdAccount => ({
  account_id: 'a1', name: '義華廣告帳號', currency: 'TWD', last_attempt_at: '2026-11-29T12:42:00Z', last_success_at: '2026-11-29T12:42:00Z',
  last_error: null, token_expires_at: '2027-01-28T04:00:00Z', token_data_access_expires_at: null, ...changes,
})
const payload = (changes: Partial<MetaCampaigns> = {}): MetaCampaigns => ({
  configured: true, as_of: NOW, accounts: [account()],
  campaigns: [
    campaign(),
    campaign({
      campaign_id: 'c2', name: '貼文：「假日參觀來了」', objective: 'OUTCOME_ENGAGEMENT', status: 'PAUSED', active: false,
      started_on: '2026-09-10', ended_on: '2026-09-20', scheduled_end_on: '2026-09-20',
      spend: 200, impressions: 1500, link_clicks: 3, leads: 0, converted: 0, completed: 0, deposited: 0,
      cost_per_lead: null, cost_per_completed: null, cost_per_deposit: null,
    }),
  ],
  ...changes,
})

async function mountSection(data: unknown = payload()) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  const get = mockGet({ [PATH]: data })
  const mounted = await mountWith(MetaCampaignsSection, { props: { active: true } })
  await flushPromises()
  return { ...mounted, get }
}
const cells = (wrapper: Awaited<ReturnType<typeof mountSection>>['wrapper'], id: string) =>
  wrapper.get(`[data-campaign="${id}"]`).findAll('td').map((cell) => cell.text())

describe('Meta 活動', () => {
  it('一列一個活動：名稱下面寫狀態與期間，後面是花費到每位預繳', async () => {
    const { wrapper } = await mountSection()
    expect(wrapper.findAll('thead th').map((th) => th.text())).toEqual([
      '活動', '花費', '曝光', '連結點擊', '名單', '轉成案件', '到場', '預繳', '每筆名單', '每位到場', '每位預繳',
    ])
    const head = wrapper.get('[data-campaign="c1"] th')
    expect(head.get('.meta-campaigns__name').text()).toBe('1219假日參觀日_名單_即時表單')
    expect(head.get('.meta-campaigns__when').text()).toBe('進行中・11/27 起，預計到 12/19')
    expect(cells(wrapper, 'c1')).toEqual(['1,516', '8,200', '96', '4', '3', '2', '1', '379', '758', '1,516'])
    expect(wrapper.get('.meta-campaigns__sync [role="status"]').text()).toBe('每小時更新・上次 11/29 20:42')
    expect(wrapper.emitted('configured')).toEqual([[true]])
  })

  it('沒有表單的活動（加強推廣貼文）只有花費，成果欄寫破折號不寫 0', async () => {
    const { wrapper } = await mountSection()
    expect(wrapper.get('[data-campaign="c2"] .meta-campaigns__when').text()).toBe('已暫停・9/10～9/20')
    expect(cells(wrapper, 'c2')).toEqual(['200', '1,500', '3', '—', '—', '—', '—', '—', '—', '—'])
  })

  it('正式站沒設 Meta 廣告帳號：整塊不出現，並告訴外層不是自動', async () => {
    const { wrapper } = await mountSection({ configured: false, as_of: NOW, accounts: [], campaigns: [] })
    expect(wrapper.find('.meta-campaigns').exists()).toBe(false)
    expect(wrapper.emitted('configured')).toEqual([[false]])
  })

  it('活動超過八個先收起來，按了才全部列出', async () => {
    const many = Array.from({ length: 11 }, (_, i) => campaign({ campaign_id: `c${i}`, name: `活動 ${i}` }))
    const { wrapper } = await mountSection(payload({ campaigns: many }))
    expect(wrapper.findAll('tbody tr')).toHaveLength(8)
    await wrapper.get('.meta-campaigns__more').trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(11)
    expect(wrapper.get('.meta-campaigns__more').text()).toBe('只看最近的')
  })

  it('立即更新：用回應換掉表格、通知外層重讀；回應帶錯誤時提示警告', async () => {
    const { wrapper } = await mountSection()
    const post = mockPost({ [`${PATH}/sync`]: payload({ campaigns: [campaign({ spend: 1900 })] }) })
    await wrapper.get('[data-test="meta-sync"]').trigger('click')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(`${PATH}/sync`)
    expect(cells(wrapper, 'c1')[0]).toBe('1,900')
    expect(wrapper.emitted('synced')).toHaveLength(1)
    expect(notifyWarning).not.toHaveBeenCalled()

    post.mockResolvedValue(payload({ accounts: [account({ last_error: '讀取廣告帳號（HTTP 400、code 190）' })] }) as never)
    await wrapper.get('[data-test="meta-sync"]').trigger('click')
    await flushPromises()
    expect(notifyWarning).toHaveBeenCalledWith('Meta 花費更新失敗：讀取廣告帳號（HTTP 400、code 190）')
  })

  it('讀取失敗：寫出原因；是權杖失效（code 190）就說要重新產生，數字留著', async () => {
    const { wrapper } = await mountSection(payload({ accounts: [account({ last_error: '讀取廣告帳號（HTTP 400、code 190）', last_attempt_at: '2026-11-29T12:45:00Z' })] }))
    const alert = wrapper.get('.el-alert').text()
    expect(alert).toContain('Meta 花費最近一次讀取失敗（11/29 20:45）')
    expect(alert).toContain('讀取廣告帳號（HTTP 400、code 190）。權杖失效或授權到期，要重新授權一次。下面是上次成功抓到的數字。')
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
  })

  it('授權剩 14 天內才提醒；權杖本身不會到期時看資料存取到期', async () => {
    const soon = await mountSection(payload({ accounts: [account({ token_expires_at: '2026-12-05T04:00:00Z' })] }))
    expect(soon.wrapper.get('[data-test="meta-token"]').text()).toContain('Meta 的授權 12/05 12:00 到期（剩 6 天）')
    cleanup()
    // 延長過的用戶權杖：到期是空的，90 天的資料存取期限才是實際的期限。
    const dataAccess = await mountSection(payload({ accounts: [account({ token_expires_at: null, token_data_access_expires_at: '2026-12-10T04:00:00Z' })] }))
    expect(dataAccess.wrapper.get('[data-test="meta-token"]').text()).toContain('Meta 的授權 12/10 12:00 到期（剩 11 天）')
    cleanup()
    const later = await mountSection(payload({ accounts: [account({ token_expires_at: null, token_data_access_expires_at: '2027-02-27T13:48:00Z' })] }))
    expect(later.wrapper.find('[data-test="meta-token"]').exists()).toBe(false)
  })

  it('期間、狀態與提醒的寫法', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-24T12:00:00+08:00')) // 資料是 2026 年；跨年後時間會多寫年份
    const today = '2026-11-29'
    expect(dayText('2026-09-10', today)).toBe('9/10')
    expect(dayText('2025-12-31', today)).toBe('2025/12/31')
    expect(periodText({ active: true, started_on: '2026-11-27', ended_on: null, scheduled_end_on: null }, today)).toBe('11/27 起')
    // 排程的結束日已經過了還在跑（延長過）：不寫過期的日期。
    expect(periodText({ active: true, started_on: '2026-11-01', ended_on: null, scheduled_end_on: '2026-11-20' }, today)).toBe('11/1 起')
    expect(periodText({ active: false, started_on: '2026-09-10', ended_on: '2026-09-10', scheduled_end_on: null }, today)).toBe('9/10')
    expect(periodText({ active: true, started_on: null, ended_on: null, scheduled_end_on: null }, today)).toBe('還沒開始投放')
    expect(statusText({ active: false, status: 'ACTIVE' })).toBe('已結束')
    expect(statusText({ active: false, status: null })).toBe('已結束')
    expect(statusText({ active: false, status: 'PENDING_REVIEW' })).toBe('審核中')
    expect(hasLeads({ leads: 0, converted: 1 })).toBe(true)
    const now = new Date(NOW).getTime()
    expect(tokenNotice([{ token_expires_at: null, token_data_access_expires_at: null }], now)).toBe('')
    expect(tokenNotice([{ token_expires_at: '2026-11-29T04:00:00Z', token_data_access_expires_at: '2027-02-27T13:48:00Z' }], now))
      .toBe('Meta 的授權已在 11/29 12:00 到期，花費不會再更新；要重新授權一次。')
    expect(lastSyncedAt([{ last_success_at: '2026-11-29T12:42:00Z' }, { last_success_at: '2026-11-29T11:00:00Z' }])).toBe('2026-11-29T11:00:00Z')
    expect(lastSyncedAt([{ last_success_at: '2026-11-29T12:42:00Z' }, { last_success_at: null }])).toBeNull()
  })
})

describe('廣告成效：Meta 花費改自動之後', () => {
  const roi: AdRoi = {
    as_of: NOW, touch: 'last', months: ['2026-11'],
    google: { configured: false, error: null, currency: null, time_zone: null, fetched_at: null, campaigns: [] },
    rows: [{
      key: 'meta', spend: 1516, spend_state: 'ok', missing_months: 0, clicks: 96, cases: 3, completed: 2, no_show: 0, deposited: 1,
      assist_cases: 0, assist_completed: 0, assist_deposited: 0, cost_per_case: 505, cost_per_completed: 758, cost_per_deposit: 1516, cost_partial: false,
    }],
    pending: { upcoming: 0, awaiting_attendance: 0, considering: 0 }, by_campus: [],
  }
  const entries = [
    { month: '2026-11', platform: 'meta', amount: 3000, note: '月初手填', updated_at: NOW },
    { month: '2026-11', platform: 'line', amount: 500, note: null, updated_at: NOW },
  ]

  async function mountAds(meta: unknown) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(NOW))
    mockGet({ '/admin/admissions/ad-roi': roi, '/admin/admissions/ad-spend': { entries }, [PATH]: meta })
    const mounted = await mountWith(AdsTab, { props: { active: true } })
    await flushPromises()
    return mounted.wrapper
  }

  it('說明 Meta 花費是自動抓的；手填的 Meta 那筆標示不計入、不能再編輯；新增花費的平台沒有 Meta', async () => {
    const wrapper = await mountAds(payload())
    expect(wrapper.get('.ads-meta-auto').text()).toContain('Meta 花費自動從廣告帳號抓')
    const [metaEntry, lineEntry] = wrapper.findAll('.ads-spend__list li')
    expect(metaEntry!.get('.ads-spend__note').text()).toBe('已改成自動抓，這筆不計入')
    expect(metaEntry!.findAll('button').map((b) => b.text())).toEqual(['刪除'])
    expect(lineEntry!.findAll('button').map((b) => b.text())).toEqual(['編輯', '刪除'])
    await wrapper.get('[data-test="ads-add"]').trigger('click')
    await flushPromises()
    const options = wrapper.findComponent(AdSpendDialog).findComponent(ElSelect).findAllComponents({ name: 'ElOption' })
    expect(options.map((option) => option.props('label'))).toEqual(['ChatGPT', 'LINE', '其他網路廣告', '離線花費'])
  })

  it('沒設 Meta 廣告帳號：照舊手填，Meta 那筆可以編輯', async () => {
    const wrapper = await mountAds({ configured: false, as_of: NOW, accounts: [], campaigns: [] })
    expect(wrapper.find('.ads-meta-auto').exists()).toBe(false)
    expect(wrapper.findAll('.ads-spend__list li')[0]!.get('.ads-spend__note').text()).toBe('月初手填')
    expect(wrapper.findAll('.ads-spend__list li')[0]!.findAll('button').map((b) => b.text())).toEqual(['編輯', '刪除'])
  })
})
