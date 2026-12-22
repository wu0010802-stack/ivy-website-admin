// 使用小技巧頁（2026-11-10）：內容資料的完整性（連結、角色、截圖）與頁面的篩選、角色顯示。
// 2026-11-20：入口從側欄搬到頁首；頁面改成可展開的清單＋搜尋。
// 2026-11-26：搜尋同義詞與標示、別的分類還有幾條、展開的那條寫進網址與複製連結、截圖放大。
// 2026-11-29：圖文教學（每一步自己的小標與截圖）。
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { Role } from '../api/types'
import { routes } from '../router'
import { NAV_GROUPS, SEARCH_ONLY_GROUPS, canListNavItem, canSeeNavItem } from '../router/nav'
import { useAuthStore } from '../stores/auth'
import manifest from '../assets/tips/manifest.json'
import { KEY_TIP_KEYWORDS, TIPS, TIP_SECTIONS, formatKey, isGuide, matchSnippet, splitKeys, splitMatches, stepLead, stepTexts, tipImages, tipSearchParts, type TipStep } from '../tips/tips'
import { tipSectionForPath } from '../tips/pageSections'
import TipsView from '../views/TipsView.vue'
import { testUser } from './fixtures'

const shotFiles = Object.keys(import.meta.glob('../assets/tips/*.webp'))
  .map(path => path.replace('../assets/tips/', '').replace('.webp', ''))
const sizes = manifest as Record<string, { width: number; height: number }>

describe('小技巧資料', () => {
  it('每條的 id 不重複、分類存在、至少一句說明', () => {
    const ids = TIPS.map(tip => tip.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const tip of TIPS) {
      expect(TIP_SECTIONS.map(section => section.key)).toContain(tip.section)
      expect(tip.steps.length, tip.id).toBeGreaterThan(0)
    }
  })

  it('「前往」連結都對得到後台的頁面', () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    for (const tip of TIPS.filter(tip => tip.to)) {
      const resolved = router.resolve({ path: tip.to!.path, query: tip.to!.query })
      expect(resolved.name, `${tip.id} → ${tip.to!.path}`).not.toBe('not-found')
    }
  })

  it('寫給某些角色的小技巧，那些角色進得了它連去的頁面（不會寫錯誰能用）', () => {
    const byPath = new Map(NAV_GROUPS.flatMap(group => group.items).map(item => [item.path, item]))
    for (const tip of TIPS.filter(tip => tip.to && tip.roles)) {
      const item = byPath.get(tip.to!.path)
      if (!item?.capability) continue
      for (const role of tip.roles!) expect(canSeeNavItem(item, testUser(role)), `${tip.id}：${role}`).toBe(true)
    }
  })

  // 2026-12-08 審查：「成效統計」那條寫「只有總管理者看得到」卻沒設 roles，「只列我能用的」對櫃台也列出來。
  it('寫「只有總管理者」的小技巧都設了 roles，而且只有總管理者', () => {
    // 「只有總管理者與校區管理者能改」這類是說同一條裡的某個動作，不算。
    for (const tip of TIPS.filter(tip => /只有總管理者(?!與)/.test(tip.roleNote ?? ''))) {
      expect(tip.roles, tip.id).toEqual(['super_admin'])
    }
  })

  it('有寫截圖的都拍了，資料夾裡也沒有沒人用的截圖', () => {
    // 整條一張的截圖，加上圖文教學每一步自己的截圖。
    const wanted = TIPS.flatMap(tip => tipImages(tip).map(item => item.image))
    expect(new Set(wanted).size).toBe(wanted.length)
    expect([...shotFiles].sort()).toEqual([...wanted].sort())
    expect(Object.keys(sizes).sort()).toEqual([...wanted].sort())
    for (const tip of TIPS) {
      for (const item of tipImages(tip)) {
        expect(item.alt, `${tip.id}／${item.image} 缺截圖說明`).toBeTruthy()
        expect(sizes[item.image]!.width).toBeGreaterThan(0)
      }
    }
  })

  it('圖文教學：每一步都有小標、說明與自己的截圖；示意圖要標出來', () => {
    const guides = TIPS.filter(isGuide)
    expect(guides.map(tip => tip.id)).toEqual(['line-group-setup'])
    for (const tip of guides) {
      // 整條一張的截圖和每步一張的版型不混用
      expect(tip.image, tip.id).toBeUndefined()
      expect(tip.steps.length, tip.id).toBeGreaterThan(2)
      for (const step of tip.steps as TipStep[]) {
        expect(typeof step, tip.id).toBe('object')
        expect(step.lead, `${tip.id}：${step.text}`).toBeTruthy()
        expect(step.image, `${tip.id}：${step.lead}`).toBeTruthy()
        expect(step.imageAlt, `${tip.id}：${step.lead}`).toBeTruthy()
        // LINE 那一側不是真的截圖：說明文字寫「示意圖」的，圖下面也要有那一行小字（反過來也是）
        expect(Boolean(step.caption), `${tip.id}：${step.lead}`).toBe(step.imageAlt!.includes('示意圖'))
      }
    }
    // 一般的步驟（字串、或只帶 feature 的物件）不算圖文教學
    expect(isGuide(TIPS.find(tip => tip.id === 'attend-inline')!)).toBe(false)
    expect(stepLead('一般的步驟')).toBeUndefined()
    expect(stepTexts({ lead: '小標', text: '說明' })).toEqual(['小標', '說明'])
  })

  it('按鍵：mod 在 Mac 是 ⌘、其他系統是 Ctrl，反引號拆成按鍵', () => {
    expect(formatKey('mod+K', true)).toBe('⌘K')
    expect(formatKey('mod+K', false)).toBe('Ctrl＋K')
    expect(formatKey('Shift', true)).toBe('Shift')
    // 單獨的 mod（按住再點）後面不帶「＋」
    expect(formatKey('mod', false)).toBe('Ctrl')
    expect(formatKey('mod', true)).toBe('⌘')
    expect(splitKeys('按 `mod+Enter` 送出', false)).toEqual([
      { kind: 'text', value: '按 ' },
      { kind: 'key', value: 'Ctrl＋Enter' },
      { kind: 'text', value: ' 送出' },
    ])
    // 每條說明的反引號都成對，不會整段被當成按鍵。
    for (const tip of TIPS) {
      for (const text of [tip.title, ...tip.steps.flatMap(stepTexts)]) {
        expect(text.split('`').length % 2, `${tip.id}：${text}`).toBe(1)
      }
    }
  })
})

describe('搜尋用的字', () => {
  const tip = (id: string) => TIPS.find(item => item.id === id)!

  it('有寫按鍵的條目多收「快捷鍵」這些字；keywords 是畫面上沒寫到的說法', () => {
    expect(tipSearchParts(tip('search'))).toEqual(expect.arrayContaining(KEY_TIP_KEYWORDS))
    expect(tipSearchParts(tip('closure'))).not.toContain('快捷鍵')
    expect(tipSearchParts(tip('closure'))).toContain('颱風假')
    // 兩種按鍵寫法都在
    expect(tipSearchParts(tip('search')).join(' ')).toContain('⌘K')
    expect(tipSearchParts(tip('search')).join(' ')).toContain('Ctrl＋K')
    // 已經寫在標題或步驟裡的字不用再列一次
    for (const item of TIPS) {
      const visible = [item.title, ...item.steps.flatMap(stepTexts)].join(' ')
      for (const word of item.keywords ?? []) expect(visible, `${item.id}：${word}`).not.toContain(word)
    }
  })

  it('splitMatches：標出每個符合的地方，全形與大小寫不同也算，標的是原文', () => {
    expect(splitMatches('「匯出 CSV」匯出的是', ['匯出'])).toEqual([
      { value: '「', hit: false },
      { value: '匯出', hit: true },
      { value: ' CSV」', hit: false },
      { value: '匯出', hit: true },
      { value: '的是', hit: false },
    ])
    expect(splitMatches('Ctrl＋K', ['ctrl+k'])).toEqual([{ value: 'Ctrl＋K', hit: true }])
    expect(splitMatches('匯出 CSV', ['csv', '匯'])).toEqual([
      { value: '匯', hit: true },
      { value: '出 ', hit: false },
      { value: 'CSV', hit: true },
    ])
    expect(splitMatches('沒在搜尋', [])).toEqual([{ value: '沒在搜尋', hit: false }])
    expect(splitMatches('', ['匯出'])).toEqual([])
  })

  it('matchSnippet：搜尋字只在步驟裡時回那一句；標題就有、或只對到 keywords 時不回', () => {
    const steps = ['第一句沒有。第二句有游標，按 `mod+K`。', '另一步也有游標。']
    expect(matchSnippet('標題', steps, ['游標'], false)).toBe('第二句有游標，按 `mod+K`。')
    expect(matchSnippet('標題有游標', steps, ['游標'], false)).toBeNull()
    // 標題只對到一部分：列出補上另一個字的那一句
    expect(matchSnippet('標題有游標', steps, ['游標', '第一句'], false)).toBe('第一句沒有。')
    expect(matchSnippet('標題', steps, ['快捷鍵'], false)).toBeNull()
    expect(matchSnippet('標題', steps, [], false)).toBeNull()
    // 按鍵照這台電腦顯示的寫法比對
    expect(matchSnippet('標題', steps, ['ctrl+k'], false)).toBe('第二句有游標，按 `mod+K`。')
    expect(matchSnippet('標題', steps, ['ctrl+k'], true)).toBeNull()
  })
})

describe('入口', () => {
  it('不在側欄；側欄搜尋找得到，所有角色都看得到', () => {
    expect(NAV_GROUPS.flatMap(group => group.items).some(item => item.path === '/tips')).toBe(false)
    const item = SEARCH_ONLY_GROUPS.flatMap(group => group.items).find(i => i.name === 'tips')!
    expect(item.path).toBe('/tips')
    for (const role of ['super_admin', 'campus_admin', 'editor', 'reception', 'readonly'] as Role[]) {
      expect(canListNavItem(item, testUser(role), { admissions: false }), role).toBe(true)
    }
    const route = routes.flatMap(record => [record, ...(record.children ?? [])]).find(record => record.name === 'tips')!
    expect(route.meta!.title).toBe('使用小技巧')
  })

  it('頁首從哪一頁點，先打開那一頁相關的分類；其他頁打開全部', () => {
    expect(tipSectionForPath('/visit-requests')).toBe('visits')
    expect(tipSectionForPath('/visit-requests/42')).toBe('visits')
    expect(tipSectionForPath('/visit-calendar')).toBe('sessions')
    expect(tipSectionForPath('/admissions')).toBe('admissions')
    expect(tipSectionForPath('/admissions-stats')).toBe('admissions')
    expect(tipSectionForPath('/content/home-hero')).toBe('content')
    expect(tipSectionForPath('/media')).toBe('content')
    expect(tipSectionForPath('/users')).toBe('account')
    expect(tipSectionForPath('/meta-leads')).toBe('visits')
    expect(tipSectionForPath('/notifications')).toBe('visits')
    expect(tipSectionForPath('/contact-phrases')).toBe('visits')
    expect(tipSectionForPath('/analytics')).toBe('system')
    expect(tipSectionForPath('/line-notifications')).toBe('system')
    expect(tipSectionForPath('/')).toBeNull()
    expect(tipSectionForPath('/policies')).toBeNull()
    expect(tipSectionForPath('/tips')).toBeNull()
    expect(tipSectionForPath('/visit-requests-old')).toBeNull()
    // 對到的分類都真的有小技巧
    for (const path of ['/visit-requests', '/visit-calendar', '/admissions', '/content/x', '/users', '/meta-leads', '/analytics', '/audit', '/system-status', '/line-notifications']) {
      expect(TIPS.some(tip => tip.section === tipSectionForPath(path)), path).toBe(true)
    }
  })
})

// jsdom 沒有 scrollIntoView（從 #tip-<id> 連進來時會捲過去）。
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {}
})

const wrappers: VueWrapper[] = []
afterEach(() => {
  while (wrappers.length) wrappers.pop()!.unmount()
})

async function mountTips(role: Role, options: { admissions?: boolean; query?: Record<string, string>; hash?: string } = {}) {
  const pinia = createPinia()
  const auth = useAuthStore(pinia)
  auth.user = testUser(role, { campus_keys: role === 'super_admin' ? [] : ['yihua'] })
  auth.features = { admissions: options.admissions ?? true, password_reset_email: false }
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push({ path: '/tips', query: options.query, hash: options.hash })
  await router.isReady()
  const wrapper = mount(TipsView, { attachTo: document.body, global: { plugins: [pinia, router, ElementPlus] } })
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, router }
}

const titles = (wrapper: VueWrapper) => wrapper.findAll('.tip__title').map(el => el.text())

describe('小技巧頁', () => {
  it('預設列出全部（通用版），每條寫出誰能用', async () => {
    const { wrapper } = await mountTips('reception')
    expect(wrapper.findAll('li.tip')).toHaveLength(TIPS.length)
    const search = wrapper.get('#tip-search')
    expect(search.get('.tip__who').text()).toBe('誰能用：所有人')
    expect(wrapper.get('#tip-users-more .tip__who').text()).toBe('誰能用：總管理者')
    expect(wrapper.get('#tip-export .tip__who').text()).toBe('誰能用：總管理者、校區管理者、櫃台（總管理者以外要另外授權）')
  })

  it('招生功能沒開時，招生的小技巧與「填招生資料」那句都不出現', async () => {
    const { wrapper } = await mountTips('super_admin', { admissions: false })
    expect(wrapper.find('#tip-funnel-move').exists()).toBe(false)
    expect(wrapper.find('#tips-admissions').exists()).toBe(false)
    expect(wrapper.get('#tip-attend-inline').text()).not.toContain('招生資料')
    expect(wrapper.findAll('.status-tab').map(tab => tab.text())).not.toContain(expect.stringContaining('招生入學'))
  })

  it('只列我能用的：櫃台看不到總管理者限定與內容編輯的小技巧，分類也跟著少', async () => {
    const { wrapper, router } = await mountTips('reception', { query: { mine: '1' } })
    expect(wrapper.find('#tip-users-more').exists()).toBe(false)
    expect(wrapper.find('#tip-live-preview').exists()).toBe(false)
    expect(wrapper.find('#tip-exclude').exists()).toBe(false)
    expect(wrapper.find('#tip-notes').exists()).toBe(true)
    expect(wrapper.findAll('.status-tab').map(tab => tab.text()).join()).not.toContain('官網內容')
    // 取消勾選寫回網址
    await wrapper.get('.el-checkbox input').setValue(false)
    await flushPromises()
    expect(router.currentRoute.value.query.mine).toBeUndefined()
    expect(wrapper.find('#tip-users-more').exists()).toBe(true)
  })

  it('分類按鈕寫進網址，只顯示那一類', async () => {
    const { wrapper, router } = await mountTips('super_admin')
    const tab = wrapper.findAll('.status-tab').find(button => button.text().startsWith('參觀場次'))!
    await tab.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.section).toBe('sessions')
    expect(tab.attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('.tips__section-title').map(el => el.text())).toEqual(['參觀場次'])
    expect(titles(wrapper)).toHaveLength(TIPS.filter(tip => tip.section === 'sessions').length)
  })

  it('「前往」只給進得去的人', async () => {
    const reception = await mountTips('reception')
    expect(reception.wrapper.find('#tip-users-more .tip__link').exists()).toBe(false)
    expect(reception.wrapper.get('#tip-preview .tip__link').text()).toBe('前往參觀案件')
    const admin = await mountTips('super_admin')
    expect(admin.wrapper.get('#tip-users-more .tip__link').attributes('href')).toBe('/users')
    expect(admin.wrapper.get('#tip-batch-attend .tip__link').attributes('href')).toBe('/visit-requests?group=past&status=confirmed')
  })

  it('按鍵畫成 kbd，標題也一樣', async () => {
    const { wrapper } = await mountTips('super_admin')
    const kbd = wrapper.get('#tip-search .tip__title kbd').text()
    expect(['⌘K', 'Ctrl＋K']).toContain(kbd)
  })

  it('預設只列標題；點標題展開步驟，再點收起；沒有「全部展開」（會把截圖全部攤開）', async () => {
    const { wrapper } = await mountTips('super_admin')
    const toggle = wrapper.get('#tip-search .tip__toggle')
    const body = wrapper.get('#tip-search-body')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.attributes('aria-controls')).toBe('tip-search-body')
    // 收起時用 until-found：頁內尋找（⌘F）找得到，內容仍在 DOM 裡
    expect(body.attributes('hidden')).toBe('until-found')
    expect(body.text()).toContain('游標會跳到')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(body.attributes('hidden')).toBeUndefined()
    await toggle.trigger('click')
    expect(body.attributes('hidden')).toBe('until-found')

    expect(wrapper.findAll('button').map(button => button.text())).not.toContain('全部展開')
    expect(wrapper.findAll('.tip__body[hidden]')).toHaveLength(TIPS.length)
  })

  it('分類與搜尋包在同一塊（桌機黏在頁首下面），清單從它後面開始', async () => {
    const { wrapper } = await mountTips('super_admin')
    const bar = wrapper.get('.tips__bar')
    expect(bar.find('.tips__tabs').exists()).toBe(true)
    expect(bar.find('.tips__search').exists()).toBe(true)
    expect(bar.find('.tips__section').exists()).toBe(false)
    // jsdom 沒有版面：量不到黏住的高度就是 0，捲動停的位置只扣頁首
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--tips-bar-h')).toBe('0px')
  })

  it('頁內尋找找到收起的內容時（beforematch）跟著標成展開', async () => {
    const { wrapper } = await mountTips('super_admin')
    await wrapper.get('#tip-search-body').trigger('beforematch')
    expect(wrapper.get('#tip-search .tip__toggle').attributes('aria-expanded')).toBe('true')
  })

  it('從 #tip-<id> 連進來時那一條自己展開', async () => {
    const pinia = createPinia()
    const auth = useAuthStore(pinia)
    auth.user = testUser('reception', { campus_keys: ['yihua'] })
    auth.features = { admissions: true, password_reset_email: false }
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push({ path: '/tips', hash: '#tip-notes' })
    await router.isReady()
    const wrapper = mount(TipsView, { attachTo: document.body, global: { plugins: [pinia, router, ElementPlus] } })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.get('#tip-notes .tip__toggle').attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('#tip-search .tip__toggle').attributes('aria-expanded')).toBe('false')
  })

  it('搜尋比對標題、步驟與按鍵的兩種寫法，分類數字跟著變；找不到時可以清除', async () => {
    const { wrapper } = await mountTips('super_admin')
    const input = wrapper.get('.tips__search input')
    await input.setValue('匯出')
    expect(titles(wrapper).some(title => title.includes('匯出 CSV'))).toBe(true)
    expect(titles(wrapper).length).toBeLessThan(TIPS.length)
    expect(wrapper.get('.status-tab').text()).toContain(String(titles(wrapper).length))
    // ⌘ 與 Ctrl 都對得到「`mod+K`」
    await input.setValue('ctrl+k')
    expect(wrapper.find('#tip-search').exists()).toBe(true)
    await input.setValue('⌘k')
    expect(wrapper.find('#tip-search').exists()).toBe(true)
    // 步驟裡的字也算（標題沒有「游標」）
    await input.setValue('游標')
    expect(wrapper.find('#tip-search').exists()).toBe(true)
    // 每個字都要對到
    await input.setValue('匯出 沒有這個字')
    expect(wrapper.findAll('li.tip')).toHaveLength(0)
    expect(wrapper.get('.empty-note').text()).toContain('沒有符合「匯出 沒有這個字」的小技巧')
    await wrapper.get('.empty-note button').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('li.tip')).toHaveLength(TIPS.length)
  })

  it('搜不到小技巧時，列出名稱或關鍵字對得到、這個帳號進得去的後台頁面', async () => {
    const admin = await mountTips('super_admin')
    await admin.wrapper.get('.tips__search input').setValue('SMTP')
    expect(admin.wrapper.findAll('li.tip')).toHaveLength(0)
    const pages = admin.wrapper.get('.tips__pages')
    expect(pages.text()).toContain('要找的是這一頁嗎？')
    expect(pages.findAll('a').map(a => [a.text(), a.attributes('href')])).toEqual([['系統狀態', '/system-status']])
    // 櫃台進不去系統狀態：不列，只剩清除搜尋
    const reception = await mountTips('reception')
    await reception.wrapper.get('.tips__search input').setValue('SMTP')
    expect(reception.wrapper.get('.empty-note').text()).toContain('沒有符合「SMTP」的小技巧')
    expect(reception.wrapper.find('.tips__pages').exists()).toBe(false)
    // 小技巧頁自己不列（搜「技巧」側欄會給這一頁）
    await admin.wrapper.get('.tips__search input').setValue('新手')
    expect(admin.wrapper.find('.tips__pages').exists()).toBe(false)
  })

  it('選了某一類又搜到 0 條時，那一類的按鈕仍在、標成選取', async () => {
    const { wrapper } = await mountTips('super_admin', { query: { section: 'sessions' } })
    await wrapper.get('.tips__search input').setValue('匯出 CSV')
    const pressed = wrapper.findAll('.status-tab').filter(tab => tab.attributes('aria-pressed') === 'true')
    expect(pressed.map(tab => tab.text())).toEqual(['參觀場次0 條'])
  })

  it('搜尋：畫面上沒寫的說法也找得到（快捷鍵、颱風假、圖片）', async () => {
    const { wrapper } = await mountTips('super_admin')
    const input = wrapper.get('.tips__search input')
    await input.setValue('快捷鍵')
    const withKeys = TIPS.filter(tip => [tip.title, ...tip.steps.flatMap(stepTexts)].some(text => text.includes('`')))
    expect(wrapper.findAll('li.tip').map(li => li.attributes('id'))).toEqual(withKeys.map(tip => `tip-${tip.id}`))
    expect(wrapper.find('#tip-search').exists()).toBe(true)
    await input.setValue('颱風假')
    expect(wrapper.findAll('li.tip').map(li => li.attributes('id'))).toEqual(['tip-closure'])
    await input.setValue('圖片')
    expect(wrapper.find('#tip-media-more').exists()).toBe(true)
    await input.setValue('改期')
    expect(wrapper.find('#tip-slot-card').exists()).toBe(true)
  })

  it('搜尋：標出符合的字；只在步驟裡的，收起的列下面列出那一句，展開後不重複', async () => {
    const { wrapper } = await mountTips('super_admin')
    const input = wrapper.get('.tips__search input')
    expect(wrapper.find('mark').exists()).toBe(false)
    await input.setValue('匯出')
    expect(wrapper.findAll('#tip-export .tip__title mark').map(mark => mark.text())).toEqual(['匯出', '匯出'])
    // 標題就有搜尋字：不用再列一句
    expect(wrapper.find('#tip-export .tip__snippet').exists()).toBe(false)
    await input.setValue('游標')
    const snippet = wrapper.get('#tip-search .tip__snippet')
    expect(snippet.text()).toContain('游標會跳到左上角')
    expect(snippet.get('mark').text()).toBe('游標')
    expect(snippet.find('kbd').exists()).toBe(true)
    await wrapper.get('#tip-search .tip__toggle').trigger('click')
    expect(wrapper.find('#tip-search .tip__snippet').exists()).toBe(false)
    expect(wrapper.get('#tip-search-body mark').text()).toBe('游標')
  })

  it('選了某一類時搜尋：別的分類有符合的要講，按一下看全部分類（搜尋字留著）', async () => {
    const { wrapper, router } = await mountTips('super_admin', { query: { section: 'visits' } })
    const input = wrapper.get('.tips__search input')
    const elsewhere = (word: string) => TIPS.filter(tip => tip.section !== 'visits'
      && [tip.title, ...tip.steps.flatMap(stepTexts), ...(tip.keywords ?? [])].join(' ').includes(word)).length
    // 這一類 0 條、別類有
    await input.setValue('密碼')
    expect(wrapper.findAll('li.tip')).toHaveLength(0)
    expect(wrapper.get('.empty-note').text()).toContain(`「參觀案件」這一類沒有符合「密碼」的小技巧，其他分類有 ${elsewhere('密碼')} 條。`)
    expect(wrapper.get('[aria-live]').text()).toBe(`找到 0 條小技巧，其他分類還有 ${elsewhere('密碼')} 條`)
    // 這一類有、別類也有
    await input.setValue('匯出')
    expect(wrapper.findAll('li.tip').length).toBeGreaterThan(0)
    expect(wrapper.get('.tips__elsewhere').text()).toContain(`其他分類還有 ${elsewhere('匯出')} 條符合「匯出」`)
    await wrapper.get('.tips__elsewhere button').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.section).toBeUndefined()
    expect(wrapper.find('.tips__elsewhere').exists()).toBe(false)
    expect((input.element as HTMLInputElement).value).toBe('匯出')
    expect(wrapper.find('#tip-stats-drill').exists()).toBe(true)
    // 沒在搜尋時不寫這一句（別類本來就有別的小技巧）
    await router.replace({ path: '/tips', query: { section: 'visits' } })
    await input.setValue('')
    expect(wrapper.find('.tips__elsewhere').exists()).toBe(false)
    // 哪裡都沒有：照舊是清除搜尋
    await input.setValue('沒有這個字')
    expect(wrapper.get('.empty-note').text()).toContain('沒有符合「沒有這個字」的小技巧。')
    expect(wrapper.get('.empty-note button').text()).toBe('清除搜尋')
  })

  it('展開的那一條寫進網址（分類照留），收起就拿掉', async () => {
    const { wrapper, router } = await mountTips('super_admin', { query: { section: 'visits' } })
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    await wrapper.get('#tip-notes .tip__toggle').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.hash).toBe('#tip-notes')
    expect(router.currentRoute.value.query.section).toBe('visits')
    // 自己點開的不捲動
    expect(scrolled).not.toHaveBeenCalled()
    // 再開一條：網址換成後開的那條，前一條仍展開
    await wrapper.get('#tip-next .tip__toggle').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.hash).toBe('#tip-next')
    expect(wrapper.get('#tip-notes .tip__toggle').attributes('aria-expanded')).toBe('true')
    // 收起不是網址上的那條：網址不動
    await wrapper.get('#tip-notes .tip__toggle').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.hash).toBe('#tip-next')
    await wrapper.get('#tip-next .tip__toggle').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.hash).toBe('')
    expect(scrolled).not.toHaveBeenCalled()
    scrolled.mockRestore()
  })

  it('連結指的那一條被分類或「只列我能用的」濾掉時，拿掉條件讓它出現', async () => {
    const { wrapper, router } = await mountTips('reception', { query: { section: 'content', mine: '1' }, hash: '#tip-account' })
    expect(router.currentRoute.value.query.section).toBeUndefined()
    expect(router.currentRoute.value.query.mine).toBeUndefined()
    expect(router.currentRoute.value.hash).toBe('#tip-account')
    expect(wrapper.get('#tip-account .tip__toggle').attributes('aria-expanded')).toBe('true')
    // 同一類裡的連結不動分類
    const same = await mountTips('reception', { query: { section: 'visits' }, hash: '#tip-notes' })
    expect(same.router.currentRoute.value.query.section).toBe('visits')
    expect(same.wrapper.get('#tip-notes .tip__toggle').attributes('aria-expanded')).toBe('true')
  })

  it('複製這一條的連結：不帶分類與只列我能用的；複製不了時請對方複製網址列', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      const { wrapper } = await mountTips('reception', { query: { section: 'visits', mine: '1' } })
      const copy = wrapper.get('#tip-notes .tip__copy')
      expect(copy.text()).toBe('複製這一條的連結')
      await copy.trigger('click')
      await flushPromises()
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/tips#tip-notes`)
      expect(document.body.textContent).toContain('已複製這一條的連結')
      writeText.mockRejectedValueOnce(new Error('denied'))
      await copy.trigger('click')
      await flushPromises()
      expect(document.body.textContent).toContain('無法自動複製')
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard')
      document.querySelectorAll('.el-message').forEach(el => el.remove())
    }
  })

  it('截圖被縮小時（手機、限高）整張可以點開看原本的大小；放得下時就是一般的圖', async () => {
    // 放在文字下面、比 440px 高的截圖照比例縮小（外框 max-width），縮到七成五以下就給放大。
    // 量不到寬度時（jsdom 沒有 ResizeObserver）也一樣：限高跟頁面寬度無關。
    const tall = TIPS.filter(tip => tip.image && sizes[tip.image] && sizes[tip.image]!.width > 560 && sizes[tip.image]!.height > 440)
    const plain = await mountTips('super_admin')
    for (const tip of tall) {
      const size = sizes[tip.image!]!
      const capped = Math.round((size.width * 440) / size.height)
      expect(plain.wrapper.get(`#tip-${tip.id} .tip__shot`).attributes('style'), tip.id).toContain(`max-width: ${capped}px`)
      expect(plain.wrapper.find(`#tip-${tip.id} .tip__zoom`).exists(), tip.id).toBe(capped < size.width * 0.75)
    }
    const short = TIPS.filter(tip => tip.image && sizes[tip.image] && !tall.includes(tip))
    for (const tip of short) {
      expect(plain.wrapper.get(`#tip-${tip.id} .tip__shot`).attributes('style'), tip.id).toBeUndefined()
    }
    const zoomedWhenCapped = (size: { width: number; height: number }) =>
      size.height > 440 && Math.round((size.width * 440) / size.height) < size.width * 0.75
    // 圖文教學每一步的圖一律排在說明下面，同樣限高（窄的 LINE 示意圖也是）。
    const guideShots = TIPS.filter(isGuide).flatMap(tip => tipImages(tip).map(item => sizes[item.image]!))
    expect(plain.wrapper.findAll('.tip__zoom').length).toBe(
      tall.filter(tip => zoomedWhenCapped(sizes[tip.image!]!)).length + guideShots.filter(zoomedWhenCapped).length,
    )

    const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
    const innerWidth = window.innerWidth
    vi.stubGlobal('ResizeObserver', class {
      private readonly callback: () => void
      constructor(callback: () => void) { this.callback = callback }
      observe() { this.callback() }
      disconnect() {}
    })
    try {
      // 手機：頁面 358px 寬
      Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 358 })
      window.innerWidth = 390
      const phone = await mountTips('super_admin')
      const wide = phone.wrapper.get('#tip-preview .tip__zoom')
      expect(wide.get('img').attributes('alt')).toBe(TIPS.find(tip => tip.id === 'preview')!.imageAlt)
      expect(wide.text()).toBe('放大')
      expect(phone.wrapper.find('.tips__zoom-scroll').exists()).toBe(false)
      await wide.trigger('click')
      await flushPromises()
      const dialog = phone.wrapper.get('.tips__zoom-dialog')
      expect(dialog.text()).toContain('寬螢幕點案件，右邊直接預覽')
      expect(dialog.text()).toContain('左右拖動可以看截圖的其他地方')
      const big = dialog.get('.tips__zoom-scroll img')
      expect(Number(big.attributes('width'))).toBe(sizes['visit-preview']!.width)
      expect(dialog.get('.tips__zoom-scroll').attributes('tabindex')).toBe('0')

      // 桌機 1440：不高的寬截圖幾乎是原本的大小、窄截圖放在右欄，都不給放大；只有限高縮小的給
      Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 1124 })
      window.innerWidth = 1440
      const desktop = await mountTips('super_admin')
      expect(desktop.wrapper.find('#tip-export .tip__zoom').exists()).toBe(false)
      expect(desktop.wrapper.find('#tip-search .tip__zoom').exists()).toBe(false)
      expect(desktop.wrapper.find('#tip-live-preview .tip__zoom').exists()).toBe(true)
      expect(desktop.wrapper.get('#tip-preview img').attributes('loading')).toBe('lazy')
    } finally {
      if (width) Object.defineProperty(Element.prototype, 'clientWidth', width)
      window.innerWidth = innerWidth
      vi.unstubAllGlobals()
    }
  })

  it('圖文教學：標題旁標出來；展開後每一步是編號、小標、說明與那一步的圖', async () => {
    const { wrapper } = await mountTips('super_admin')
    const guide = TIPS.find(tip => tip.id === 'line-group-setup')!
    const steps = guide.steps as TipStep[]
    const row = wrapper.get('#tip-line-group-setup')
    expect(row.get('.tip__badge').text()).toBe('圖文教學')
    expect(row.get('.tip__toggle').text()).toBe(`${guide.title}圖文教學`)
    expect(wrapper.findAll('.tip__badge')).toHaveLength(1)
    expect(row.get('.tip__who').text()).toBe('誰能用：總管理者')

    const items = row.findAll('ol.tip__guide > li.tip__guide-step')
    expect(items).toHaveLength(steps.length)
    // 一般條目的版型（一串步驟＋整條一張圖）不出現
    expect(row.find('.tip__steps').exists()).toBe(false)
    items.forEach((item, index) => {
      const step = steps[index]!
      expect(item.get('.tip__guide-num').text()).toBe(String(index + 1))
      expect(item.get('.tip__guide-num').attributes('aria-hidden')).toBe('true')
      expect(item.get('.tip__guide-lead').text()).toBe(step.lead)
      expect(item.get('.tip__guide-text').text()).toBe(step.text)
      const img = item.get('.tip__shot img')
      expect(img.attributes('alt')).toBe(step.imageAlt)
      expect(img.attributes('loading')).toBe('lazy')
      expect(Number(img.attributes('width'))).toBe(sizes[step.image!]!.width)
      expect(item.find('.tip__caption').exists()).toBe(Boolean(step.caption))
      if (step.caption) expect(item.get('.tip__caption').text()).toBe('LINE 畫面示意')
    })
    expect(row.get('.tip__link').attributes('href')).toBe('/line-notifications')
    // 頁名是英文開頭：「前往」後面空一格
    expect(row.get('.tip__link').text()).toBe('前往 LINE 通知')
    expect(row.get('.tip__copy').text()).toBe('複製這一條的連結')
    // 櫃台進不去 LINE 通知：沒有「前往」，教學照樣看得到
    const reception = await mountTips('reception')
    expect(reception.wrapper.find('#tip-line-group-setup .tip__link').exists()).toBe(false)
    expect(reception.wrapper.findAll('#tip-line-group-setup .tip__guide-step')).toHaveLength(steps.length)
  })

  it('特別強調的條目：只有 LINE 群組教學那一列標出來，其他列照舊', async () => {
    expect(TIPS.filter(tip => tip.highlight).map(tip => tip.id)).toEqual(['line-group-setup'])
    const { wrapper } = await mountTips('reception')
    expect(wrapper.findAll('li.tip.is-highlight').map(li => li.attributes('id'))).toEqual(['tip-line-group-setup'])
    // 展開、搜尋都不影響：強調的是那一列，不是某個狀態
    await wrapper.get('#tip-line-group-setup .tip__toggle').trigger('click')
    expect(wrapper.get('#tip-line-group-setup').classes()).toEqual(expect.arrayContaining(['is-open', 'is-highlight']))
    await wrapper.get('.tips__search input').setValue('驗證碼')
    expect(wrapper.get('#tip-line-group-setup').classes()).toContain('is-highlight')
    expect(wrapper.find('#tip-line-group-setup .tip__title mark').exists()).toBe(false)
    expect(wrapper.find('#tip-line-group-setup mark').exists()).toBe(true)
  })

  it('圖文教學：小標與說明裡的字都搜得到，收起的列下面列出對到的那一句', async () => {
    const { wrapper } = await mountTips('super_admin')
    const input = wrapper.get('.tips__search input')
    // 只在小標裡
    await input.setValue('產生驗證碼')
    expect(wrapper.find('#tip-line-group-setup').exists()).toBe(true)
    expect(wrapper.get('#tip-line-group-setup .tip__snippet').text()).toContain('按「產生驗證碼」')
    // 只在說明裡
    await input.setValue('未到場')
    expect(wrapper.find('#tip-line-group-setup').exists()).toBe(true)
    await wrapper.get('#tip-line-group-setup .tip__toggle').trigger('click')
    expect(wrapper.findAll('#tip-line-group-setup .tip__guide-text mark').map(mark => mark.text())).toContain('未到場')
    // 畫面上沒寫的說法
    await input.setValue('綁定')
    expect(wrapper.find('#tip-line-group-setup').exists()).toBe(true)
  })

  it('圖文教學：手機上後台截圖被縮小，點開看原本的大小，標題是那一步的小標', async () => {
    const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
    const innerWidth = window.innerWidth
    vi.stubGlobal('ResizeObserver', class {
      private readonly callback: () => void
      constructor(callback: () => void) { this.callback = callback }
      observe() { this.callback() }
      disconnect() {}
    })
    try {
      Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 358 })
      window.innerWidth = 390
      const { wrapper } = await mountTips('super_admin')
      const steps = TIPS.find(tip => tip.id === 'line-group-setup')!.steps as TipStep[]
      const index = steps.findIndex(step => step.image === 'line-guide-refresh')
      const item = wrapper.findAll('#tip-line-group-setup .tip__guide-step')[index]!
      await item.get('.tip__zoom').trigger('click')
      await flushPromises()
      const dialog = wrapper.get('.tips__zoom-dialog')
      expect(dialog.text()).toContain(steps[index]!.lead)
      expect(Number(dialog.get('.tips__zoom-scroll img').attributes('width'))).toBe(sizes['line-guide-refresh']!.width)
    } finally {
      if (width) Object.defineProperty(Element.prototype, 'clientWidth', width)
      window.innerWidth = innerWidth
      vi.unstubAllGlobals()
    }
  })

  it('有截圖的條目附上圖片與說明文字，延遲載入', async () => {
    const { wrapper } = await mountTips('super_admin')
    const withShot = TIPS.filter(tip => tip.image && shotFiles.includes(tip.image))
    for (const tip of withShot) {
      const img = wrapper.get(`#tip-${tip.id} img`)
      expect(img.attributes('alt')).toBe(tip.imageAlt)
      expect(img.attributes('loading')).toBe('lazy')
      expect(Number(img.attributes('width'))).toBe(sizes[tip.image!]!.width)
    }
  })
})
