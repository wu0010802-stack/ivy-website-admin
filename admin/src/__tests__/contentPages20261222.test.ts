// 2026-12-22 後台 UI/UX：長清單的項目標題帶名稱、照片說明就在同一頁補、移除有內容的項目先問、
// 素材編輯視窗的欄位順序、說明收成一句。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, ref, type Component } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, matchedRouteKey } from 'vue-router'
import ElementPlus, { ElMessage } from 'element-plus'
import AdmissionContentView from '../views/AdmissionContentView.vue'
import CurriculumPageView from '../views/CurriculumPageView.vue'
import DayExperienceView from '../views/DayExperienceView.vue'
import EnvironmentPageView from '../views/EnvironmentPageView.vue'
import MediaLibraryView from '../views/MediaLibraryView.vue'
import PrivacyPolicyView from '../views/PrivacyPolicyView.vue'
import MediaPickerDialog from '../components/MediaPickerDialog.vue'
import MediaSlotField from '../components/MediaSlotField.vue'
import PagePhotoField from '../components/PagePhotoField.vue'
import { api } from '../api/client'
import type { MediaAssetOut, MediaSlotPayload } from '../api/types'
import { resetUploadLimits } from '../composables/mediaUpload'
import { resetTitleFontCoverage } from '../composables/useTitleFontCoverage'
import { useAuthStore } from '../stores/auth'
import { mediaPage, testUser } from './fixtures'

const sources = import.meta.glob(['../views/*.vue', '../components/*.vue'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const wrappers: VueWrapper[] = []
const originalScroll = Element.prototype.scrollIntoView
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }) as never)
  Element.prototype.scrollIntoView = vi.fn()
  resetTitleFontCoverage()
  resetUploadLimits()
})
afterEach(() => {
  wrappers.forEach((w) => w.unmount())
  wrappers.length = 0
  vi.restoreAllMocks()
  Element.prototype.scrollIntoView = originalScroll
  document.body.innerHTML = ''
})

const LIMITS = { max_image_bytes: 1000, max_video_bytes: 1000, image_types: ['image/jpeg'], video_types: ['video/mp4'], purge_delay_days: 7 }

function asset(overrides: Partial<MediaAssetOut> = {}): MediaAssetOut {
  return {
    id: 'm1', campus_key: null, kind: 'image', status: 'ready', original_filename: 'garden.jpg',
    content_type: 'image/jpeg', size_bytes: 2048, width: 2000, height: 1500, duration_seconds: null,
    created_at: '2026-12-20T02:00:00Z', created_by_email: null, archived_at: null, deleted_at: null,
    purge_after: null, replaces_media_id: null, alt_text: null, source_attribution: null, caption: null,
    license_note: null, tags: [], crop_focus_x: null, crop_focus_y: null, processing_error: null,
    usage_count: 0, used_in: [], version: 1, variants: [],
    ...overrides,
  }
}

async function mountView(component: Component, path = '/', role: 'super_admin' | 'readonly' = 'super_admin') {
  const pinia = createPinia()
  useAuthStore(pinia).user = testUser(role, { id: 'me', email: 'me@example.invalid', campus_keys: ['yihua'] })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: defineComponent({ template: '<div />' }) }] })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(component as ReturnType<typeof defineComponent>, {
    attachTo: document.body,
    global: { plugins: [pinia, router, ElementPlus], provide: { [matchedRouteKey as symbol]: computed(() => router.currentRoute.value.matched[0]) } },
  } as never)
  wrappers.push(wrapper)
  await flushPromises()
  return wrapper
}

/** 載入已存的內容；payload 為 null 表示從未存過。 */
function mockItem(kind: string, payload: unknown = null) {
  vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
    if (path === '/admin/media/upload-limits') return LIMITS as never
    if (path.startsWith('/admin/media?')) return mediaPage([asset()]) as never
    if (!path.startsWith('/admin/content-items/')) return [] as never
    const revision = payload && { id: 'rev-1', version: 1, created_at: '2026-12-20T00:00:00Z', payload, review_status: 'draft' }
    return { id: 'item', kind, campus_key: null, latest_version: payload ? 1 : 0, current_published_revision_id: null, latest_revision: revision } as never
  })
}

const item = (wrapper: VueWrapper, list: string, i: number) => wrapper.get(`[data-list="${list}"] > [data-list-item="${i}"]`)
const items = (wrapper: VueWrapper, list = '') => wrapper.findAll(`${list ? `[data-list="${list}"] > ` : ''}.repeat-item`)
const heading = (wrapper: VueWrapper, list: string, i: number) => item(wrapper, list, i).get('.page-copy__item-title').text()
const removeButton = (row: DOMWrapper<Element>) => row.findAll('button').find((b) => b.text() === '移除')!

/** 目前開著的確認泡泡（掛在 body 底下）。 */
function openConfirm() {
  return Array.from(document.body.querySelectorAll<HTMLElement>('.el-popconfirm'))
    .find((el) => el.closest<HTMLElement>('.el-popper')?.style.display !== 'none') ?? null
}
/** 按「移除」後等泡泡打開（Element Plus 晚一個計時器才顯示），回傳上面的字。 */
async function askedToRemove(row: DOMWrapper<Element>) {
  await removeButton(row).trigger('click')
  await vi.waitFor(() => expect(openConfirm()).not.toBeNull())
  return openConfirm()!.textContent ?? ''
}
async function pressInConfirm(text: string) {
  Array.from(openConfirm()!.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)!.click()
  await flushPromises()
}

describe('長頁面的項目標題帶名稱', () => {
  it('特色教學頁：方向、作品、五件事都是「第 N 個・名稱」，邊改邊跟著變，清空就只剩序號', async () => {
    mockItem('curriculum_page')
    const wrapper = await mountView(CurriculumPageView, '/content/curriculum-page')
    const value = (list: string, i: number) => (item(wrapper, list, i).get('input').element as HTMLInputElement).value
    expect(value('gallery', 4)).not.toBe('')
    expect(heading(wrapper, 'directions', 0)).toBe(`第 1 個方向・${value('directions', 0)}`)
    expect(heading(wrapper, 'gallery', 4)).toBe(`第 5 件作品・${value('gallery', 4)}`)
    expect(heading(wrapper, 'daily', 1)).toBe(`第 2 件事・${value('daily', 1)}`)

    const input = item(wrapper, 'gallery', 4).get('input')
    const node = input.element
    await input.setValue('大樹的四季')
    expect(heading(wrapper, 'gallery', 4)).toBe('第 5 件作品・大樹的四季')
    // 名稱不是 key：打字時輸入框不能被換掉，不然游標會跳走。
    expect(item(wrapper, 'gallery', 4).get('input').element).toBe(node)
    await input.setValue('  ')
    expect(heading(wrapper, 'gallery', 4)).toBe('第 5 件作品')
  })

  it('環境頁：小事、空間、時段也帶名稱', async () => {
    mockItem('environment_page')
    const wrapper = await mountView(EnvironmentPageView, '/content/environment-page')
    const named = (list: string, i: number) => (item(wrapper, list, i).findAll('.el-form-item').find((el) => el.find('.el-form-item__label').text() === '名稱')!.get('input').element as HTMLInputElement).value
    expect(heading(wrapper, 'care_items', 0)).toBe(`第 1 件小事・${named('care_items', 0)}`)
    expect(heading(wrapper, 'spaces', 2)).toBe(`第 3 個空間・${named('spaces', 2)}`)
    expect(heading(wrapper, 'meals', 4)).toBe(`第 5 個時段・${named('meals', 4)}`)
  })
})

describe('選了照片以後，說明就在同一頁補', () => {
  it('焦點在照片上點：說明不再寫「在下面點選焦點」', () => {
    const stale = Object.entries(sources).filter(([, src]) => src.includes('在下面點選焦點')).map(([path]) => path)
    expect(stale).toEqual([])
    expect(Object.values(sources).join('').match(/在上面的照片點選焦點/g)).toHaveLength(9)
  })

  async function uploadInPicker(wrapper: VueWrapper) {
    await wrapper.findAll('button').find((b) => b.text() === '從素材庫選照片')!.trigger('click')
    await flushPromises()
    const note = document.body.querySelector('.picker__alt-note')?.textContent ?? ''
    const warning = vi.spyOn(ElMessage, 'warning')
    vi.spyOn(api, 'upload').mockResolvedValue(asset({ id: 'new' }) as never)
    const input = document.body.querySelector<HTMLInputElement>('.picker__file')!
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'new.jpg', { type: 'image/jpeg' })], configurable: true })
    input.dispatchEvent(new Event('change'))
    await flushPromises()
    return { note, message: (warning.mock.calls[0]![0] as { message: string }).message }
  }

  it('下面就有說明欄的照片：提示叫人在照片下面補，不叫人去素材庫', async () => {
    mockItem('x')
    const photo = ref<MediaSlotPayload | null>(null)
    const alt = ref('')
    const wrapper = mount(() => h(PagePhotoField, {
      photo: photo.value, 'onUpdate:photo': (v: MediaSlotPayload | null | undefined) => (photo.value = v ?? null),
      alt: alt.value, 'onUpdate:alt': (v: string | undefined) => (alt.value = v ?? ''),
      label: '首屏照片', builtin: '內建照片', builtinSrc: '',
    }), { global: { plugins: [ElementPlus] }, attachTo: document.body })
    wrappers.push(wrapper)
    const { note, message } = await uploadInPicker(wrapper)
    expect(message).toBe('已上傳並選用。請在照片下面補上圖片說明。')
    expect(note).toContain('照片下面')
    expect(note).not.toContain('素材庫')
    expect(photo.value?.media_id).toBe('new')
    expect(wrapper.findAll('.el-form-item__label').map((el) => el.text())).toContain('首屏照片說明')
  })

  it('自己沒有說明欄的版位（例如封面）：照舊叫人到素材庫補', async () => {
    mockItem('x')
    const wrapper = mount(() => h(MediaSlotField, { modelValue: null, builtin: '內建封面' }), { global: { plugins: [ElementPlus] }, attachTo: document.body })
    wrappers.push(wrapper)
    const { note, message } = await uploadInPicker(wrapper)
    expect(message).toContain('可以到素材庫按「編輯」補上')
    expect(note).toContain('素材庫')
  })
})

describe('移除有內容的項目先問', () => {
  const moment = (key: string, overrides: Record<string, unknown> = {}) => ({
    key, time: '08:00', label: '早晨', caption: '', title: '打招呼', story: '故事', question: '', answer: '', photo: null, alt: '', tint: null, ...overrides,
  })
  const day = (moments: unknown[]) => ({
    eyebrow: '', eyebrow_en: '', note: '', source_note: '', moments,
    film_desktop: null, film_mobile: null, film_poster: null, film_caption_zh: null, film_caption_en: null,
  })

  it('孩子的一天：先問，「先不要」就留著；按「移除」只少那一張，焦點到下一張的標題', async () => {
    mockItem('day_experience', day([moment('a'), moment('b', { time: '10:00', label: '探索' }), moment('c', { time: '12:00', label: '午餐' })]))
    const wrapper = await mountView(DayExperienceView, '/content/day-experience')
    expect(await askedToRemove(items(wrapper, 'moments')[1]!)).toContain('移除「10:00・探索」？')
    expect(items(wrapper, 'moments')).toHaveLength(3)
    await pressInConfirm('先不要')
    await vi.waitFor(() => expect(openConfirm()).toBeNull())
    expect(items(wrapper, 'moments')).toHaveLength(3)

    await askedToRemove(items(wrapper, 'moments')[1]!)
    await pressInConfirm('移除')
    expect(items(wrapper, 'moments')).toHaveLength(2)
    expect(items(wrapper, 'moments')[1]!.text()).toContain('午餐')
    expect(document.activeElement).toBe(items(wrapper, 'moments')[1]!.get('.repeat-item__toggle').element)
  })

  it('孩子的一天：剛新增、還沒填的卡片一按就移除；移除最後一張，焦點到前一張', async () => {
    mockItem('day_experience', day([moment('a'), moment('b', { time: '', label: '', title: '', story: '' })]))
    const wrapper = await mountView(DayExperienceView, '/content/day-experience')
    await removeButton(items(wrapper, 'moments')[1]!).trigger('click')
    await flushPromises()
    expect(openConfirm()).toBeNull()
    expect(items(wrapper, 'moments')).toHaveLength(1)
    expect(document.activeElement).toBe(items(wrapper, 'moments')[0]!.get('.repeat-item__toggle').element)
  })

  it('隱私權政策：有內文先問；確認後泡泡立刻收掉，不會留在下一段上再按一次', async () => {
    mockItem('privacy_policy', { title: '隱私權政策', updated_on: '2026-12-01', sections: ['甲', '乙', '丙'].map((heading) => ({ heading, body: `${heading}的內文` })) })
    const wrapper = await mountView(PrivacyPolicyView, '/content/privacy-policy')
    expect(await askedToRemove(items(wrapper)[0]!)).toContain('移除「甲」？')
    await pressInConfirm('移除')
    expect(items(wrapper).map((row) => row.get('.repeat-item__index').text())).toEqual(['1乙', '2丙'])
    expect(openConfirm()).toBeNull()
    expect(items(wrapper)[0]!.element.contains(document.activeElement)).toBe(true)
  })

  it('入學資訊：步驟、階段、補助、退費規定有內容都先問；空白的不問', async () => {
    mockItem('admission_content', {
      notice: '', intro: '', uniform_week: [], uniform_note: '', pickup_notes: [], registration_notes: [], fee_intro: '',
      allowance_title: '', allowance: [], allowance_note: '',
      steps: [{ when: '', title: '預約參觀', text: '說明' }, { when: '', title: '', text: '' }],
      phases: [{ tag: '', title: '', items: ['水壺'], tips: [] }, { tag: '', title: '', items: [], tips: [] }],
      subsidies: [{ amount: '15,000', unit: '元／學期', who: '', by: '' }, { amount: '', unit: '元／學期', who: '', by: '' }],
      refunds: [{ title: '', groups: [{ label: '', lines: ['全額退還'] }], note: '' }, { title: '', groups: [{ label: '', lines: [] }], note: '' }],
    })
    const wrapper = await mountView(AdmissionContentView, '/content/admission')
    for (const [list, name] of [['steps', '預約參觀'], ['phases', '第 1 個階段'], ['subsidies', '第 1 項補助'], ['refunds', '第 1 種情況']] as const) {
      await removeButton(items(wrapper, list)[1]!).trigger('click')
      await flushPromises()
      expect(openConfirm(), list).toBeNull()
      expect(items(wrapper, list), list).toHaveLength(1)
      expect(items(wrapper, list)[0]!.element.contains(document.activeElement), list).toBe(true)
      if (list === 'steps') continue // 至少留一步，只剩一步時不能移除
      expect(await askedToRemove(items(wrapper, list)[0]!), list).toContain(`移除「${name}」？`)
      await pressInConfirm('移除')
      expect(items(wrapper, list), list).toHaveLength(0)
      // 清單空了：焦點停在清單的位置，下一個就是「新增」。
      expect(document.activeElement, list).toBe(wrapper.get(`[data-list="${list}"]`).element)
    }
    expect(removeButton(items(wrapper, 'steps')[0]!).attributes('disabled')).toBeDefined()
  })

  it('唯讀帳號：移除鈕跟著整張表單停用', async () => {
    mockItem('admission_content', {
      notice: '', intro: '', uniform_week: [], uniform_note: '', pickup_notes: [], registration_notes: [], fee_intro: '',
      allowance_title: '', allowance: [], allowance_note: '', phases: [], subsidies: [], refunds: [],
      steps: [{ when: '', title: '預約參觀', text: '說明' }, { when: '', title: '', text: '' }],
    })
    const wrapper = await mountView(AdmissionContentView, '/content/admission', 'readonly')
    expect(items(wrapper, 'steps').map((row) => removeButton(row).attributes('disabled') !== undefined)).toEqual([true, true])
  })
})

describe('素材庫的視窗', () => {
  it('編輯素材：圖片說明排在裁切焦點前面，內容自己捲、按鈕固定在下緣', async () => {
    mockItem('x')
    const wrapper = await mountView(MediaLibraryView, '/media')
    await wrapper.findAll('button').find((b) => b.text() === '編輯')!.trigger('click')
    await flushPromises()
    const dialog = wrapper.findAllComponents({ name: 'ElDialog' }).find((d) => d.props('title') === '編輯素材')!
    expect(dialog.findAll('.el-form-item__label').map((el) => el.text()).slice(0, 2)).toEqual(['圖片說明', '預設裁切焦點'])
    expect(dialog.get('.el-dialog').classes()).toContain('dialog-fit')
    expect(dialog.props('top')).toBe('5vh')
  })

  it('選照片的視窗往上放，卡片行高不沿用表單欄位的 32px；直式照片不撐高整排', async () => {
    mockItem('x')
    const wrapper = mount(MediaPickerDialog, { props: { modelValue: true }, global: { plugins: [ElementPlus] }, attachTo: document.body })
    wrappers.push(wrapper)
    expect(wrapper.getComponent({ name: 'ElDialog' }).props('top')).toBe('4vh')
    const rule = (file: string, selector: string) => sources[file]!.split(`\n${selector} {`)[1]!.split('}')[0]!
    expect(rule('../components/MediaPickerDialog.vue', '.picker__item')).toMatch(/font: inherit;[\s\S]*line-height: 1\.5;/)
    const thumb = rule('../views/MediaLibraryView.vue', '.media__thumb')
    expect(thumb).toContain('min-height: 0;')
    expect(thumb).toContain('overflow: hidden;')
  })
})

describe('內容頁的說明收成一句，其餘放進 lead-more', () => {
  it.each([
    'CurriculumPageView',
    'EnvironmentPageView',
    'AboutPageView',
    'DayExperienceView',
    'PrivacyPolicyView',
    'AdmissionContentView',
    'BookingContentView',
  ])('%s', (name) => {
    const source = sources[`../views/${name}.vue`]!
    const slot = (key: string) => source.split(`<template #${key}>`)[1]?.split('</template>')[0] ?? ''
    // 強調的提醒留在外面，不算在那一句裡。
    expect(slot('lead').replace(/<strong>[\s\S]*?<\/strong>。?/g, '').match(/。/g)).toHaveLength(1)
    expect(slot('lead-more').trim()).not.toBe('')
    expect(slot('lead-more')).not.toContain('<strong>')
  })
})
