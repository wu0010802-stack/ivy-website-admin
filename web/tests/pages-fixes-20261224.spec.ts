// @vitest-environment happy-dom
// 2026-12-24 第二輪稽核「其他公開頁與共用」：每一條守原本壞掉的那個樣子（編號同 output/audit 的 BUG-xxx）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, ref, watch, type App } from 'vue'
import fixture from '../server/data/site-fixture.json'
import type { SiteContent } from '../app/types/site-content'
import { classPlan } from '../app/utils/admission-classes'
import { campusShortNames, countWord } from '../app/utils/campus-count'
import { heartsGeometry } from '../app/utils/environment-windows'
import { roundLayout, squareLayout } from '../app/utils/passport-stamp'
import { punctuationBreaks } from '../app/utils/phrase'
import { publicCopy } from '../app/utils/public-copy'
import { aboutSeo, llmsTxt, newsListSeo } from '../app/utils/seo'

const site = fixture as unknown as SiteContent
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
const without = (key: string): SiteContent => ({ ...site, campuses: site.campuses.filter((campus) => campus.key !== key) })

vi.stubGlobal('computed', computed)
vi.stubGlobal('ref', ref)
vi.stubGlobal('watch', watch)
vi.stubGlobal('nextTick', nextTick)
let app: App | null = null
afterEach(() => { app?.unmount(); app = null; document.body.innerHTML = '' })

describe('只在標點後換行（BUG-020）', () => {
  it('標點與緊接的後引號跟著前一段，接起來一字不差', () => {
    expect(punctuationBreaks('小班照顧自己、中班打基礎、「大班」準備上小學。')).toEqual(['小班照顧自己、', '中班打基礎、', '「大班」準備上小學。'])
    expect(punctuationBreaks('他說：「好。」走吧')).toEqual(['他說：', '「好。」', '走吧'])
    expect(punctuationBreaks('沒有標點')).toEqual(['沒有標點'])
    expect(punctuationBreaks('')).toEqual([])
    const { yearsText, spiralText, heroLede, directionsText, galleryText, dailyText } = site.curriculumPage
    for (const text of [yearsText, spiralText, heroLede, directionsText, galleryText, dailyText]) expect(punctuationBreaks(text).join('')).toBe(text)
  })
  it('特色教學的內文與 404 說明在段與段之間放 <wbr>', () => {
    const curriculum = read('app/components/CurriculumContent.vue')
    for (const field of ['heroLede', 'yearsText', 'spiralText', 'directionsText', 'galleryText', 'dailyText']) {
      expect(curriculum).toContain(`<template v-for="(part, k) in punctuationBreaks(page.${field})" :key="k"><wbr v-if="k">{{ part }}</template>`)
    }
    expect(read('app/error.vue')).toContain('in punctuationBreaks(lead)"')
  })
})

describe('版面與樣式', () => {
  it('關於頁與隱私權頁的章節不疊 scroll-margin-top（BUG-028）；隱私權頁避免孤字（BUG-042）', () => {
    expect(code('app/assets/css/about.css')).not.toContain('scroll-margin-top')
    const policy = code('app/components/PrivacyPolicyContent.vue')
    expect(policy).not.toContain('scroll-margin-top')
    expect(policy).toContain('.policy :where(p, li) { text-wrap: pretty; }')
  })
  it('必備品的間距比 .ap fieldset 的歸零優先（BUG-037）', () => {
    expect(code('app/assets/css/admission-passport.css')).toContain('.ap .ap-bring { margin-top: 20px; }')
  })
  it('首頁捲動後的 6px 圓角只給頁首那一列，不碰膠囊（BUG-038）', () => {
    const css = code('app/assets/css/studio.css')
    expect(css).not.toContain('body .header.is-hero-page.is-scrolled .menu-toggle')
    expect(css).toContain('body .header.is-hero-page.is-scrolled .header-top .menu-toggle')
  })
  it('桌機頁首的字與欄寬有上限，16px 時和原本的數值相同（BUG-043）', () => {
    const css = code('app/assets/css/studio.css')
    const wide = css.slice(css.indexOf('@media(min-width:901px) and (max-width:1700px)'))
    expect(wide).toContain('.header .nav-inner>a {min-inline-size:min(5.5rem,88px);font-size:min(.9375rem,15px)}')
    const caps = [...wide.matchAll(/min\(([\d.]+)rem,([\d.]+)px\)/g)]
    expect(caps.length).toBeGreaterThanOrEqual(12)
    for (const [, rem, px] of caps) expect(Number(rem) * 16).toBe(Number(px))
  })
  it('高對比時選單圖示的兩條線用 ButtonText（BUG-066）', () => {
    expect(code('app/assets/css/studio.css')).toMatch(/@media\(forced-colors:active\) \{\s+body \.header \.header-top \.menu-toggle>span,\s+body \.header \.header-pill \.menu-lines span \{background:ButtonText\}/)
  })
  it('照片上的焦點框是兩層色（BUG-065）', () => {
    expect(code('app/assets/css/about.css')).toMatch(/\.abh-play:focus-visible\{outline:3px solid var\(--paper\)[^}]*\}\s+\.abh-play:focus-visible::after\{[^}]*inset 0 0 0 10px var\(--ivy-forest\)/)
  })
  it('頁尾備註的長字串會斷行（BUG-080）', () => {
    expect(code('app/components/SiteFooter.vue')).toMatch(/\.footer-bottom > span \{[^}]*overflow-wrap: anywhere/)
  })
})

describe('入學頁', () => {
  it('學年度開始以後才滿 2 歲，不說「以前先來上學」（BUG-036）', () => {
    const plan = (month: number, day: number) => classPlan({ year: 2025, month, day }, 115, { year: 2026, month: 12, day: 24 })
    expect(plan(7, 31).next).toHaveLength(2)
    for (const [month, day] of [[8, 1], [8, 15], [9, 1]] as const) expect(plan(month, day).next).toEqual(['照生日分班，116 學年度讀幼幼班，之後每年升一班'])
    expect(plan(9, 2).next[1]).toContain('117 學年度以前先來上學')
  })
  it('頁內連到某一題時直接打開，不靠 hashchange（BUG-039）', () => {
    expect(read('app/components/AdmissionContent.vue')).toContain('@click="openFaq(item.link.href.slice(1))"')
  })
  it('階段不是兩個時，大標改用「新生準備」（BUG-086）', () => {
    expect(read('app/components/AdmissionContent.vue')).toContain("{{ admission.phases.length === 2 ? '新生入學二部曲' : '新生準備' }}")
  })
  it('方章的字超過四個就縮小到印框裡，四個字以內不變（BUG-083）', () => {
    expect(squareLayout('預約參觀', 92).texts[0]!.size).toBe(27.6)
    expect(squareLayout('已備', 46).texts[0]!.size).toBe(13.8)
    for (const text of ['繳報名資料', '填寫新生資料卡', '繳交新生健康檢查表']) {
      for (const row of squareLayout(text, 92).texts) expect([...row.text].length * (row.size + row.spacing)).toBeLessThanOrEqual(92 * 0.7)
    }
  })
  it('環狀字用自己算的字距，不用 textLength（BUG-048）', () => {
    const stamp = read('app/components/PassportStamp.vue')
    expect(stamp).not.toMatch(/textLength|lengthAdjust/)
    expect(stamp).toContain(':letter-spacing="layout.ring.spacing"')
    // 全形字：字寬＋字距剛好是目標長度
    const full = roundLayout({ ring: '常春藤幼兒園・分班對照', lines: ['中班'], size: 230 }).ring!
    expect(11 * (full.size + full.spacing)).toBeCloseTo(full.length, -1)
    // 有半形空格與數字：原字寬短，字距要補得比較多
    const half = roundLayout({ ring: '常春藤入學・第 2 步', lines: ['到園', '參觀'], mode: 'pair', size: 112 }).ring!
    expect(half.spacing / half.size).toBeGreaterThan(full.spacing / full.size)
  })
})

describe('環境頁', () => {
  it('平板直拿：照片寬過 600、樣式是手機間距時，小愛心照手機的落點（BUG-040）', () => {
    const tablet = heartsGeometry(728, 485, 5, true)
    expect([tablet.small, tablet.yEnd]).toEqual([24, 517])
    expect(tablet.s).toBeCloseTo(0.15 * 728, 5) // 大愛心照舊
    expect(read('app/utils/environment-windows.ts')).toContain('Math.max(1, el.lids.length), !isWide)')
  })
  it('結尾的張數讀「孩子的一天」目前的張數，正式頁與預覽都傳（BUG-049）', () => {
    expect(read('app/components/EnvironmentContent.vue')).not.toContain('六個日常片刻')
    expect(read('app/pages/environment.vue')).toContain(':day-moments="data.content.dayExperience.moments.length"')
    expect(read('app/pages/preview.vue')).toContain(':day-moments="draft.dayExperience.moments.length"')
  })
})

describe('校數與校名跟著公開的校區（BUG-085）', () => {
  const origin = 'https://ivy.example'
  it('五校都啟用時和原本一字不差', () => {
    expect(aboutSeo(site, origin)).toMatchObject({
      title: '關於常春藤｜1997 年創立、五所校園與全人教育｜常春藤幼兒園',
      description: '常春藤幼兒園 1997 年在高雄三民區義華路創立，陸續成立明華、崇德、國際、仁武校。秉持全人教育，以課綱六大領域培養孩子六大核心素養。'
    })
    expect(newsListSeo(site, origin).description).toBe('常春藤幼兒園義華、明華、崇德、國際、仁武五校的最新消息與近期活動。')
    expect(publicCopy(site).siteMeta.description).toBe('認識高雄常春藤幼兒園義華、明華、崇德、國際與仁武五校，查看校園環境、所在地、聯絡方式與參觀資訊。')
    const llms = llmsTxt(origin, site)
    expect(llms).toContain('1997 年創立以來的五校沿革、')
    expect(llms).toContain('1997 到 2027，五所校園成立的年份')
    expect(llms).toContain('：五校的最新消息與近期活動。')
  })
  it('停用一校：數字變四，不再提到那一校', () => {
    const four = without('minghua')
    const texts = [aboutSeo(four, origin).title, aboutSeo(four, origin).description, newsListSeo(four, origin).description, publicCopy(four).siteMeta.description]
    expect(texts[0]).toContain('四所校園')
    expect(texts[1]).toContain('陸續成立崇德、國際、仁武校。')
    expect(texts[2]).toBe('常春藤幼兒園義華、崇德、國際、仁武四校的最新消息與近期活動。')
    expect(texts[3]).toContain('義華、崇德、國際與仁武四校')
    expect(texts.join('')).not.toMatch(/明華|五/)
    expect(llmsTxt(origin, { ...four, siteMeta: publicCopy(four).siteMeta, admission: undefined })).not.toMatch(/五校|五所|明華/)
  })
  it('只剩一校也讀得通；順序固定照創校；404 頁的標題跟著列出的校數', () => {
    const one = { ...site, campuses: site.campuses.slice(0, 1) }
    expect(newsListSeo(one, origin).description).toBe('常春藤幼兒園義華校的最新消息與近期活動。')
    expect(aboutSeo(one, origin).description).toContain('義華路創立。秉持')
    expect(publicCopy(one).siteMeta.description).toContain('常春藤幼兒園義華校，')
    expect(campusShortNames([...site.campuses].reverse())).toEqual(['義華', '明華', '崇德', '國際', '仁武'])
    expect([countWord(4), countWord(10), countWord(12)]).toEqual(['四', '十', '12'])
    expect(read('app/error.vue')).toContain('{{ countWord(campuses.length) }}所校園</h2>')
  })
})

describe('舊連結與預覽頁', () => {
  async function runPlugin(hash: string, search = '') {
    const replace = vi.fn()
    const router = { isReady: vi.fn(async () => {}), replace: vi.fn(async () => {}) }
    vi.stubGlobal('defineNuxtPlugin', (setup: unknown) => setup)
    vi.stubGlobal('useRouter', () => router)
    vi.stubGlobal('window', { location: { hash, search, replace } })
    vi.resetModules()
    const { default: plugin } = await import('../app/plugins/legacy-hash.client')
    let done = false
    void (plugin as unknown as () => Promise<void>)().then(() => { done = true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    vi.unstubAllGlobals()
    for (const [name, fn] of Object.entries({ computed, ref, watch, nextTick })) vi.stubGlobal(name, fn)
    return { replace, router, done }
  }
  it('#/visit/<校> 整頁載入預約頁並帶著廣告參數，首頁不往下掛載（BUG-045）', async () => {
    const { replace, router, done } = await runPlugin('#/visit/yihua', '?gclid=TEST')
    expect(replace).toHaveBeenCalledWith('/visit/yihua?gclid=TEST')
    expect(router.replace).not.toHaveBeenCalled()
    expect(done).toBe(false)
  })
  it.each([['#/home/about', '/#about'], ['#/home', '/'], ['#/yihua', '/#campuses']])('%s 還是首頁，照舊由路由換', async (hash, target) => {
    const { replace, router, done } = await runPlugin(hash)
    expect(replace).not.toHaveBeenCalled()
    expect(router.replace).toHaveBeenCalledWith(target)
    expect(done).toBe(true)
  })
  it('/preview 有標題，每一種狀態都有 #main（BUG-051）', () => {
    const preview = read('app/pages/preview.vue')
    expect(preview).toContain('title: `草稿預覽｜${TITLE_BRAND}`')
    for (const status of ['checking', 'denied', 'failed']) expect(preview).toMatch(new RegExp(`<main v-(?:else-)?if="status === '${status}'" id="main"`))
    expect(preview).toContain('class="preview-device" id="main"')
  })
})

describe('預約月曆翻到底時交出焦點（BUG-064）', () => {
  it('按下的那顆停用後，焦點到另一顆', async () => {
    const { default: VisitDatePicker } = await import('../app/components/VisitDatePicker.vue')
    app = createApp({ render: () => h(VisitDatePicker, { modelValue: '', counts: { '2027-01-05': 1, '2027-02-03': 1 } }) })
    app.mount(document.body.appendChild(document.createElement('div')))
    const [prev, next] = [...document.querySelectorAll<HTMLButtonElement>('.visit-month-nav')]
    next!.focus()
    next!.click()
    await nextTick()
    await nextTick()
    expect(next!.disabled).toBe(true)
    expect(document.activeElement).toBe(prev)
    prev!.click()
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(next)
  })
})
