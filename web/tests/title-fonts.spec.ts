// @vitest-environment happy-dom
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import fontManifest from '../app/generated/font-manifest.json'
import { attachTitleFontStylesheet } from '../app/utils/title-fonts'

// 標題字 LINE Seed TW 完整字型分片（scripts/subset-critical-fonts.py 產生）的交付規則。
const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const read = (path: string) => readFileSync(local(path))
const readText = (path: string) => read(path).toString('utf8')
const publicFile = (url: string) => read(`../public${url}`)
const inlineCss = readText('../app/assets/css/font-subsets.css')
const extendedCss = publicFile(fontManifest.stylesheet.src).toString('utf8')
const codepointsOf = (text: string) => [...text].map((char) => char.codePointAt(0)!)
const siteChars = new Set(codepointsOf(readText('../../scripts/data/lineseed-site-chars.txt').replace(/\s/g, '')))
const firstScreen = JSON.parse(readText('../app/generated/first-screen-chars.json')) as { union: string, extraBoldUnion: string }
const pageChars = (JSON.parse(readText('../app/generated/page-font-chars.json')) as { pages: Record<string, { bold: string, extraBold: string }> }).pages
// 依頁面分組後每頁最多要下載的 LINE Seed（Bold＋ExtraBold）：2026-10-05 重切時最多的是 /anniversary 72 KB；
// 依字頻切的舊版 /anniversary 要 525 KB、/about 387 KB
const PAGE_FONT_BUDGET = 100 * 1024
// 改版前預載的量：Bold critical 13,820 bytes＋ExtraBold 整包 14,040 bytes。
const PRELOAD_BUDGET = 13_820 + 14_040
const SLICE_LIMIT = 60_000

interface Face { family: string, weight: number, src: string, codepoints: number[] }

function parseFaces(css: string): Face[] {
  return [...css.matchAll(/@font-face\{([^}]*)\}/g)].map(([, body]) => {
    const family = /font-family:'([^']+)'/.exec(body!)![1]!
    const weight = Number(/font-weight:(\d+)/.exec(body!)![1])
    const src = /src:url\(([^)]+)\) format\('woff2'\)/.exec(body!)![1]!
    const codepoints = /unicode-range:([^;]+)/.exec(body!)![1]!.split(',').flatMap((token) => {
      const [start, end = start] = token.replace('U+', '').split('-').map((hex) => Number.parseInt(hex, 16))
      return Array.from({ length: end! - start! + 1 }, (_, offset) => start! + offset)
    })
    return { family, weight, src, codepoints }
  })
}

const inlineFaces = parseFaces(inlineCss)
const extendedFaces = parseFaces(extendedCss)
// critical 在兩支 CSS 各宣告一次（見「每個字重最後一段一定是 critical」），算覆蓋範圍與下載量時只算 inline 那一份
const inlineFiles = new Set(inlineFaces.map((face) => face.src))
const allFaces = [...inlineFaces, ...extendedFaces.filter((face) => !inlineFiles.has(face.src))]
const sha12 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').slice(0, 12)

describe('LINE Seed TW 完整字型分片', () => {
  it.each([[700, 'chars-bd.txt'], [800, 'chars-eb.txt']])('%i 的 unicode-range 互斥，聯集就是完整字表 %s', (weight, charsFile) => {
    const faces = allFaces.filter((face) => face.weight === weight)
    const covered = faces.flatMap((face) => face.codepoints)
    expect(new Set(covered).size).toBe(covered.length)
    const chars = codepointsOf(readText(`../public/assets/fonts/${charsFile}`))
    // 空白不在字形裡，只有 critical 的 unicode-range 帶 U+20（first available font 決定行框高度）
    expect(new Set(covered)).toEqual(new Set([...chars, 0x20]))
    expect(faces.filter((face) => face.codepoints.includes(0x20)).map((face) => face.src)).toEqual([expect.stringMatching(/-critical-/)])
  })

  it('字表是完整字型：超過一萬字、依碼位排序、不含空白，涵蓋既有 737 字', () => {
    const text = readText('../public/assets/fonts/chars-bd.txt')
    const chars = codepointsOf(text)
    expect(chars.length).toBeGreaterThan(13_000)
    expect(chars).toEqual([...new Set(chars)].sort((a, b) => a - b))
    expect(/\s/.test(text)).toBe(false)
    expect(siteChars.size).toBe(737)
    for (const cp of siteChars) expect(chars).toContain(cp)
    expect(readText('../public/assets/fonts/chars-eb.txt')).toBe(text)
  })

  it('只預載首屏 critical，總量不超過改版前', () => {
    expect(fontManifest.preload.length).toBeGreaterThan(0)
    let total = 0
    for (const src of fontManifest.preload) {
      expect(src).toMatch(/-critical-[0-9a-f]{12}\.woff2$/)
      expect(inlineFaces.map((face) => face.src)).toContain(src)
      total += publicFile(src).length
    }
    expect(total).toBeLessThanOrEqual(PRELOAD_BUDGET)
  })

  it('官網既有用字仍由 inline 的 font-subsets.css 宣告；ExtraBold 只有首屏 critical 一條在 inline', () => {
    // 首頁標語的關鍵字（.studio-hero .hero-key）是 ExtraBold：critical 不在 inline 的話要等 hydration 後才有宣告，
    // 首屏那個字會先用 Bold 合成、再換字跳一下（2026-12-21 正式站實測寬度 197.3 → 189.5 px）。
    const extraBold = inlineFaces.filter((face) => face.weight === 800)
    expect(extraBold.map((face) => face.src)).toEqual([fontManifest.weights['800'].critical.src])
    expect(fontManifest.preload).toContain(extraBold[0]!.src)
    for (const cp of codepointsOf(firstScreen.extraBoldUnion)) expect(extraBold[0]!.codepoints, String.fromCodePoint(cp)).toContain(cp)
    expect(new Set(inlineFaces.map((face) => face.weight))).toEqual(new Set([700, 800]))
    const inline = new Set(inlineFaces.flatMap((face) => face.codepoints))
    for (const cp of siteChars) expect(inline.has(cp)).toBe(true)
    expect(extendedFaces.length).toBeGreaterThan(inlineFaces.length)
  })

  // WebKit（Safari、iPhone 上所有瀏覽器）算行高的字型：空白刻意不放進字形，critical 的 U+20 在這裡沒有用，會退回同字重
  // 「最後宣告」的那一段，而且馬上下載它。最後一段不是 critical 時，每頁白抓用不到的分片（一片 33–40 KB），下載期間行高
  // 先換成後備字型、載完再換回來（2026-12-22 用 WebKitGTK 2.52.6 量：環境頁首屏四顆按鈕的文字框高 28 → 21 → 28 px）。
  it.each([['inline 的 font-subsets.css', inlineFaces], ['執行時掛上的 lineseed-extended-*.css', extendedFaces]] as const)('%s：每個字重最後一段一定是 critical', (_, faces) => {
    for (const [weight, { critical }] of Object.entries(fontManifest.weights)) {
      expect(faces.filter((face) => face.weight === Number(weight)).at(-1)?.src, weight).toBe(critical.src)
    }
  })

  it('兩支 CSS 只重複宣告 critical，而且逐字相同：網址一樣才會沿用已經載好的那一份，不會重複下載', () => {
    const rules = (css: string) => css.match(/@font-face\{[^}]*\}/g)!
    const inlineRules = new Set(rules(inlineCss))
    const criticalFiles = Object.values(fontManifest.weights).map(({ critical }) => critical.src)
    expect(extendedFaces.map((face) => face.src).filter((src) => inlineFiles.has(src))).toEqual(criticalFiles)
    expect(rules(extendedCss).filter((rule) => inlineRules.has(rule))).toHaveLength(criticalFiles.length)
  })

  it.each(Object.keys(pageChars))('%s 用到的 Bold 字都在 inline，整頁要下載的分片不超過預算', (page) => {
    const fontChars = new Set(codepointsOf(readText('../public/assets/fonts/chars-bd.txt')))
    const inline = new Set(inlineFaces.flatMap((face) => face.codepoints))
    const bold = codepointsOf(pageChars[page]!.bold).filter((cp) => fontChars.has(cp))
    for (const cp of bold) expect(inline.has(cp), String.fromCodePoint(cp)).toBe(true)
    const needed = [[700, bold], [800, codepointsOf(pageChars[page]!.extraBold)]] as const
    const bytes = needed.flatMap(([weight, cps]) => allFaces.filter((face) => face.weight === weight && face.codepoints.some((cp) => cps.includes(cp))))
      .reduce((sum, face) => sum + publicFile(face.src).length, 0)
    expect(bytes).toBeLessThanOrEqual(PAGE_FONT_BUDGET)
  })

  it('字表收了各校預約頁（第二步）：校區卡是按鈕不是連結，收字腳本要直接列出（2026-11-09 稽核：第二步多抓約 100 KB）', () => {
    const visitForm = readText('../app/components/VisitForm.vue')
    expect(visitForm).toContain('<h2>填寫參觀資料</h2>')
    expect(visitForm).toMatch(/<h2 id="visit-contact-title">歡迎與\{\{ selectedCampus\.name \}\}聯絡<\/h2>/)
    const step2 = pageChars['/visit/[key]']?.bold ?? ''
    expect([...'填寫參觀資料歡迎與聯絡'].filter((ch) => !step2.includes(ch))).toEqual([])
    expect(readText('../../scripts/page-font-chars.cjs')).toContain("CAMPUS_KEYS.map((key) => `/visit/${key}`)")
  })

  it('LINE Seed TW 只由產生的兩支 CSS 宣告', () => {
    expect(allFaces.every((face) => face.family === 'LINE Seed TW')).toBe(true)
    for (const name of readdirSync(local('../app/assets/css/'))) {
      if (name === 'font-subsets.css' || !name.endsWith('.css')) continue
      expect(readText(`../app/assets/css/${name}`), name).not.toMatch(/@font-face\{[^}]*LINE Seed TW/)
    }
    const config = readText('../nuxt.config.ts')
    expect(config).toContain('fontManifest.preload')
    expect(config).not.toMatch(/lineseed-(bd|eb)\.woff/)
  })

  it('分片檔名帶內容雜湊、是 WOFF2、每片不超過 60 KB，目錄沒有殘留舊檔', () => {
    const referenced = new Set([fontManifest.stylesheet.src])
    for (const face of allFaces) {
      const bytes = publicFile(face.src)
      expect(bytes.subarray(0, 4).toString('latin1'), face.src).toBe('wOF2')
      expect(face.src).toContain(`-${sha12(bytes)}.woff2`)
      expect(bytes.length, face.src).toBeLessThanOrEqual(SLICE_LIMIT)
      referenced.add(face.src)
    }
    expect(fontManifest.stylesheet.src).toContain(`-${sha12(publicFile(fontManifest.stylesheet.src))}.css`)
    const files = readdirSync(local('../public/assets/fonts/subsets/')).map((name) => `/assets/fonts/subsets/${name}`)
    expect(new Set(files)).toEqual(referenced)
  })

  it('OFL 授權檔保留在字型旁', () => {
    const license = readText('../public/assets/fonts/lineseed-tw-OFL.txt')
    expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1')
    expect(license).toContain('Reserved Font Name "LINE Seed TW"')
  })
})

describe('attachTitleFontStylesheet', () => {
  it('把其餘分片的樣式表掛到 <head>，重複呼叫只掛一次', () => {
    // happy-dom 預設會真的去抓 <link> 的 CSS，這裡只驗 DOM
    const { settings } = (window as unknown as { happyDOM: { settings: { disableCSSFileLoading: boolean, handleDisabledFileLoadingAsSuccess: boolean } } }).happyDOM
    settings.disableCSSFileLoading = true
    settings.handleDisabledFileLoadingAsSuccess = true
    const href = fontManifest.stylesheet.src
    const first = attachTitleFontStylesheet(document, href)
    const second = attachTitleFontStylesheet(document, href)
    expect(second).toBe(first)
    expect(first.rel).toBe('stylesheet')
    expect(first.getAttribute('href')).toBe(href)
    expect(document.head.querySelectorAll('link[rel="stylesheet"]')).toHaveLength(1)
  })
})
