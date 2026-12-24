// 2026-12-22 內容編輯頁：說明收成一句＋「說明」、存檔被擋時捲到提示、過期的紅色訊息收掉、
// 消息漏選照片定位到選照片的按鈕、活動移除前先問。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, ref } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus, { ElMessage } from 'element-plus'
import ContentEditor from '../components/ContentEditor.vue'
import EditorScheduleDialog from '../components/EditorScheduleDialog.vue'
import NewsEntriesEditor from '../components/NewsEntriesEditor.vue'
import { api, ApiError } from '../api/client'
import { contentFieldErrors } from '../api/errors'
import { newArticle, newCampusArticle, newCampusEvent, revealContentPath } from '../composables/newsContent'
import { useContentItem, type ContentEditorState } from '../composables/useContentItem'
import { useAuthStore } from '../stores/auth'
import HomeNewsView from '../views/HomeNewsView.vue'
import { testUser } from './fixtures'

const wrappers: VueWrapper[] = []
const originalMatchMedia = window.matchMedia
const originalIntoView = Element.prototype.scrollIntoView
const intoView = vi.fn()
beforeEach(() => { Element.prototype.scrollIntoView = intoView })
afterEach(async () => {
  wrappers.forEach((wrapper) => wrapper.unmount())
  wrappers.length = 0
  vi.restoreAllMocks()
  intoView.mockReset()
  Element.prototype.scrollIntoView = originalIntoView
  window.matchMedia = originalMatchMedia
  ElMessage.closeAll()
  await flushPromises()
  document.body.innerHTML = ''
})

async function mountPage(component: unknown, options: Record<string, unknown> = {}) {
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser('super_admin')
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push('/')
  await router.isReady()
  const wrapper = mount(component as ReturnType<typeof defineComponent>, {
    ...options,
    global: { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } },
    attachTo: document.body,
  } as never)
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

interface Doc { title: string; note: string }

async function mountEditor(slots: Record<string, () => unknown> = {}, publishBlocker?: (payload: Doc) => string | null) {
  let editor!: ReturnType<typeof useContentItem<Doc>>
  const item = { id: 'i1', kind: 'home_about', campus_key: null, latest_version: 2, current_published_revision_id: 'r2', latest_revision: { id: 'r2', version: 2, created_at: '2026-09-25T02:00:00Z', payload: { title: '標題', note: '說明' }, review_status: 'draft', review_note: null } }
  vi.spyOn(api, 'get').mockImplementation(((path: string) => Promise.resolve(path.includes('/schedules') || path.includes('/revisions') ? [] : item)) as typeof api.get)
  const wrapper = await mountPage(defineComponent({
    setup() {
      editor = useContentItem<Doc>('home_about', { title: '', note: '' }, undefined, { publishBlocker })
      void editor.load()
      const field = (key: keyof Doc) => h('div', { 'data-field': key }, [h('input', { 'aria-label': key })])
      return () => h(ContentEditor, { editor: editor as unknown as ContentEditorState }, { default: () => [field('title'), field('note')], ...slots })
    },
  }))
  return { wrapper, editor, item }
}

const messages = () => Array.from(document.querySelectorAll<HTMLElement>('.el-message--error')).filter((el) => el.style.display !== 'none').map((el) => el.textContent)
const invalid = (...keys: string[]) => new ApiError(422, keys.map((key) => ({ loc: [key], msg: 'String should have at least 1 character', type: 'string_too_short' })))
const conflictError = () => new ApiError(409, { code: 'CONTENT_VERSION_CONFLICT', message: '內容已被其他人更新' })

// 頁面捲到很下面：提示在畫面上方看不到的地方。
function placeNotices(top: number) {
  const real = Element.prototype.getBoundingClientRect
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.editor__conflict, .editor__errors')) return { top, bottom: top + 80, height: 80, left: 0, right: 600, width: 600, x: 0, y: top, toJSON: () => ({}) } as DOMRect
    if (this.matches('.editor__actions')) return { top: 700, bottom: 768, height: 68, left: 0, right: 600, width: 600, x: 0, y: 700, toJSON: () => ({}) } as DOMRect
    return real.call(this)
  })
}

describe('頁面說明：一句＋「說明」', () => {
  it('給了 lead-more：第一句後面有「說明」，按了展開、再按收起', async () => {
    const { wrapper } = await mountEditor({ lead: () => '第一句。', 'lead-more': () => '其他的說明。' })
    const toggle = wrapper.get('.page-lead button')
    const more = document.getElementById(toggle.attributes('aria-controls')!)!
    expect(toggle.text()).toBe('說明')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(more.textContent).toBe('其他的說明。')
    expect(more.style.display).toBe('none')
    await toggle.trigger('click')
    expect(toggle.text()).toBe('收起說明')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(more.style.display).toBe('')
  })

  it('沒給 lead-more：和原本一樣，沒有按鈕', async () => {
    const { wrapper } = await mountEditor({ lead: () => '第一句。' })
    expect(wrapper.get('.page-lead').text()).toBe('第一句。')
    expect(wrapper.find('.page-lead button').exists()).toBe(false)
  })

  it('最新消息：「日期過了會自動下架」留在外面，不收起來', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ id: 'n', kind: 'home_news', campus_key: null, latest_version: 0, current_published_revision_id: null, latest_revision: null } as never)
    const wrapper = await mountPage(HomeNewsView)
    const lead = wrapper.get('.page-lead')
    const more = lead.get(`[id="${lead.get('button').attributes('aria-controls')}"]`)
    expect(lead.get('strong').text()).toContain('自動從官網下架')
    expect(more.find('strong').exists()).toBe(false)
  })
})

describe('發布途中別人存了更新的草稿（2026-12-24）', () => {
  it('顯示衝突；再按一次發布仍是自己那一版，再存檔用自己的版本號（後端會回 409）', async () => {
    const { editor } = await mountEditor()
    const mine = editor.item.value!.latest_revision!.id
    const version = editor.item.value!.latest_version
    const post = vi.spyOn(api, 'post').mockImplementation(async (_path: string) => ({
      ...editor.item.value!, latest_version: version + 1, current_published_revision_id: mine,
      latest_revision: { ...editor.item.value!.latest_revision!, id: 'someone-else', version: version + 1, payload: { title: '別人', note: '' } },
    }) as never)
    await editor.publish()
    expect(editor.conflict.value).toBe(true)
    expect(editor.isPublished.value).toBe(true)
    await editor.saveAndPublish()
    expect(post.mock.calls[1]![1]).toMatchObject({ revision_id: mine })
    editor.form.value.title = '再改'
    post.mockRejectedValue(conflictError())
    await editor.save()
    expect(post.mock.calls.at(-1)![1]).toMatchObject({ expected_version: version })
  })
})

describe('存檔被擋：捲到提示並聚焦', () => {
  it('409 版本衝突：提示在畫面外就捲過去並聚焦；載入最新、套回修改之後不再捲', async () => {
    const { editor } = await mountEditor()
    vi.spyOn(api, 'post').mockRejectedValue(conflictError())
    placeNotices(-12000)
    editor.form.value.title = '我改的'
    await editor.save()
    await flushPromises()
    const notice = document.querySelector('.editor__conflict')!
    expect(intoView).toHaveBeenCalledOnce()
    expect(intoView.mock.contexts[0]).toBe(notice)
    expect(intoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
    expect(document.activeElement).toBe(notice)
    // 維持「衝突不另外跳紅色訊息」
    expect(messages()).toEqual([])
    await editor.reloadLatest()
    await flushPromises()
    editor.restoreStash()
    await flushPromises()
    expect(intoView).toHaveBeenCalledOnce()
  })

  it('提示本來就看得到：只聚焦、不捲', async () => {
    const { editor } = await mountEditor()
    vi.spyOn(api, 'post').mockRejectedValue(conflictError())
    placeNotices(200)
    await editor.save()
    await flushPromises()
    expect(intoView).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(document.querySelector('.editor__conflict'))
  })

  it('減少動態時直接到位', async () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never
    const { editor } = await mountEditor()
    vi.spyOn(api, 'post').mockRejectedValue(conflictError())
    placeNotices(-500)
    await editor.save()
    await flushPromises()
    expect(intoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
  })

  it('422 只有一個欄位：直接跳到那一欄；好幾個：停在錯誤清單', async () => {
    const { wrapper, editor } = await mountEditor()
    const post = vi.spyOn(api, 'post').mockRejectedValue(invalid('note'))
    placeNotices(-12000)
    await editor.save()
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.get('input[aria-label="note"]').element)
    intoView.mockClear()
    post.mockRejectedValue(invalid('title', 'note'))
    await editor.save()
    await flushPromises()
    const list = document.querySelector('.editor__errors')
    expect(intoView).toHaveBeenCalledOnce()
    expect(intoView.mock.contexts[0]).toBe(list)
    expect(document.activeElement).toBe(list)
  })

  // 對話框開著時頁面在後面自己捲、焦點也跑到遮罩後面的欄位：先關掉再跳過去。
  it.each([
    ['欄位沒填對', () => invalid('note'), 'input[aria-label="note"]'],
    ['別人先存過', conflictError, '.editor__conflict'],
  ])('按「儲存並排程」被擋（%s）：關掉對話框，焦點到要改的地方', async (_why, reject, selector) => {
    const { wrapper, editor } = await mountEditor()
    vi.spyOn(api, 'post').mockRejectedValue(reject())
    editor.form.value.note = '改過'
    await flushPromises()
    await wrapper.findAll('button').find((button) => button.text() === '排程發布')!.trigger('click')
    await flushPromises()
    const dialog = wrapper.getComponent(EditorScheduleDialog)
    expect(dialog.props('modelValue')).toBe(true)
    expect(await editor.schedule('2099-01-05T09:00:00+08:00')).toBe(false)
    await flushPromises()
    expect(dialog.props('modelValue')).toBe(false)
    expect(document.activeElement).toBe(document.querySelector(selector))
  })

  it('錯誤對不到畫面上的欄位：停在錯誤清單', async () => {
    const { editor } = await mountEditor()
    vi.spyOn(api, 'post').mockRejectedValue(invalid('unknown_field'))
    await editor.save()
    await flushPromises()
    expect(document.activeElement).toBe(document.querySelector('.editor__errors'))
  })
})

describe('不自動消失的紅色訊息', () => {
  it('先失敗再成功：紅色訊息收掉', async () => {
    const { editor, item } = await mountEditor()
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce(invalid('title'))
    await editor.save()
    await flushPromises()
    expect(messages()).toHaveLength(1)
    post.mockResolvedValue({ ...item, latest_version: 3 } as never)
    expect(await editor.save()).toBe(true)
    await flushPromises()
    expect(messages()).toEqual([])
  })

  it('同一個錯誤連續兩次：第二次仍看得到', async () => {
    const { editor } = await mountEditor()
    vi.spyOn(api, 'post').mockRejectedValue(invalid('title'))
    await editor.save()
    await flushPromises()
    await editor.save()
    await flushPromises()
    expect(messages()).toHaveLength(1)
  })

  it('發布前檢查沒過、補了一部分再按：只留最新那一句；補完發布成功就全部收掉', async () => {
    let missing = ['大廳', '教室']
    const { editor, item } = await mountEditor({}, () => (missing.length ? `「${missing.join('」、「')}」還沒選照片` : null))
    vi.spyOn(api, 'post').mockResolvedValue({ ...item, latest_version: 3 } as never)
    await editor.saveAndPublish()
    missing = ['教室']
    await editor.saveAndPublish()
    await flushPromises()
    expect(messages()).toHaveLength(1)
    expect(messages()[0]).toContain('「教室」還沒選照片')
    missing = []
    expect(await editor.saveAndPublish()).toBe(true)
    await flushPromises()
    expect(messages()).toEqual([])
  })

  it('離開這一頁就收掉', async () => {
    const { wrapper, editor } = await mountEditor()
    vi.spyOn(api, 'post').mockRejectedValue(invalid('title'))
    await editor.save()
    await flushPromises()
    wrapper.unmount()
    await flushPromises()
    expect(messages()).toEqual([])
  })
})

describe('消息與活動清單', () => {
  async function mountEntries(articles: ReturnType<typeof newArticle | typeof newCampusArticle>[] = [newCampusArticle()], events = [newCampusEvent()], mode: 'campus' | 'global' = 'campus') {
    const state = { articles: ref(articles), events: ref(events) }
    const wrapper = await mountPage(defineComponent({
      setup: () => () => h('div', [h(NewsEntriesEditor, { articles: state.articles.value, events: state.events.value, mode, maxArticles: 12, maxEvents: 12 })]),
    }))
    return { wrapper, ...state }
  }
  const removeIn = (wrapper: VueWrapper, list: string, index: number) => wrapper.findAll(`[data-list="${list}"] > .repeat-item`)[index]!.findAll('button').find((b) => b.text() === '移除')!
  const confirmButton = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('.el-popconfirm button')).find((b) => b.textContent?.trim() === text)

  it('漏選照片的錯誤：聚焦「從素材庫選照片」，不是日期', async () => {
    const { wrapper } = await mountEntries()
    expect(await revealContentPath(wrapper.element as HTMLElement, ['articles', 0, 'image'], '照片')).toBe(true)
    const photo = wrapper.get('[data-field="image"]')
    expect(document.activeElement).toBe(photo.get('.media-field__actions button').element)
  })

  it('內文裡漏選的圖片：聚焦那一段的選圖按鈕，不是圖片說明', async () => {
    const article = newCampusArticle()
    article.body = [{ type: 'image', image: '', alt: '', caption: '' }]
    const { wrapper } = await mountEntries([article])
    // 後端的位置在段落後面多一層型別（段落依 type 區分），畫面上沒有這一層。
    const [error] = contentFieldErrors(new ApiError(422, [{ loc: ['articles', 0, 'body', 0, 'image', 'image'], msg: 'Input should be a valid string', type: 'string_type' }]), 'home_news')
    expect(error).toMatchObject({ path: ['articles', 0, 'body', 0, 'image'], label: '最新消息第 1 則・內文第 1 段・圖片' })
    await revealContentPath(wrapper.element as HTMLElement, error!.path, '圖片')
    expect(document.activeElement).toBe(wrapper.get('.news-body__block .media-field__actions button').element)
  })

  // 後端只說得出是哪一則；停在整則會先聚焦「日期」，月曆自己打開、蓋住下面的紅字。
  it('指定校區沒有勾：停在標紅的「適用校區」，不是日期', async () => {
    const { wrapper } = await mountEntries([{ ...newArticle(), scope: 'campus', campus_keys: [] }], [], 'global')
    await revealContentPath(wrapper.element as HTMLElement, ['articles', 0])
    expect(intoView.mock.contexts.at(-1)).toBe(wrapper.get('.scope-field').element)
    expect(wrapper.get('.scope-field__campuses').element.contains(document.activeElement)).toBe(true)
  })

  it('有內容的活動移除前先問；確定後焦點到下一筆，全部移除後到標題', async () => {
    const { wrapper, events } = await mountEntries([], [{ ...newCampusEvent(), title: '開放日' }, { ...newCampusEvent(), title: '園遊會' }])
    await removeIn(wrapper, 'events', 0).trigger('click')
    await flushPromises()
    expect(events.value).toHaveLength(2)
    // 確認泡泡由計時器延後打開，輪詢等它出現。
    await vi.waitFor(() => expect(document.body.textContent).toContain('移除「開放日」？'), { timeout: 5000 })
    expect(confirmButton('先不要')).toBeTruthy()
    confirmButton('移除')!.click()
    await flushPromises()
    expect(events.value.map((e) => e.title)).toEqual(['園遊會'])
    expect(document.activeElement).toBe(wrapper.get('[data-list="events"] .repeat-item__toggle').element)
  })

  it('剛新增、還沒填的活動一按就移除；清單空了焦點到「近期活動」', async () => {
    const { wrapper, events } = await mountEntries([], [newCampusEvent()])
    await removeIn(wrapper, 'events', 0).trigger('click')
    await flushPromises()
    expect(events.value).toHaveLength(0)
    expect(document.activeElement?.textContent).toBe('近期活動')
  })

  it('移除最後一則消息：焦點到上一則', async () => {
    const { wrapper, articles } = await mountEntries([newCampusArticle(), newCampusArticle()], [])
    await removeIn(wrapper, 'articles', 1).trigger('click')
    await flushPromises()
    expect(articles.value).toHaveLength(1)
    expect(document.activeElement).toBe(wrapper.get('[data-list="articles"] .repeat-item__toggle').element)
  })
})
