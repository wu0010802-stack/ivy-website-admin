import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { beforeAll, describe, expect, it } from 'vitest'
import { COMPACT_ENTRANCE_MEDIA } from '../app/utils/entrance-timeline'
import { ANNI_INTRO_GATE_SCRIPT } from '../app/utils/inline-scripts'
import { heroMayAutoplay } from '../app/utils/media-policy'

// 2026-10-21 正式站效能與畫面掃描的前五條修正（README 同日段落）。
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('three 不進任何頁面的 SSR prefetch', () => {
  type Entry = { src?: string; file?: string; prefetch?: boolean }
  let hook: (manifest: Record<string, Entry>) => void
  beforeAll(async () => {
    ;(globalThis as { defineNuxtConfig?: unknown }).defineNuxtConfig = (config: unknown) => config
    const config = (await import('../nuxt.config')).default as { hooks: { 'build:manifest': typeof hook } }
    hook = config.hooks['build:manifest']
  })
  it('三個來源都排除：three-lite 共用 chunk、three 套件本身、布幕引擎', () => {
    const manifest: Record<string, Entry> = {
      'utils/three-lite.ts': { src: 'utils/three-lite.ts', file: 'DoRHXMqb.js', prefetch: true },
      'node_modules/three/build/three.module.js': { src: 'node_modules/three/build/three.module.js', prefetch: true },
      'utils/entranceCurtain.ts': { src: 'utils/entranceCurtain.ts', prefetch: true },
      'utils/paperPrints.ts': { src: 'utils/paperPrints.ts', prefetch: true }
    }
    hook(manifest)
    expect(manifest['utils/three-lite.ts']!.prefetch).toBe(false)
    expect(manifest['node_modules/three/build/three.module.js']!.prefetch).toBe(false)
    expect(manifest['utils/entranceCurtain.ts']!.prefetch).toBe(false)
    expect(manifest['utils/paperPrints.ts']!.prefetch).toBe(true)
  })
})

describe('30 週年開場影片的連線閘門', () => {
  // 閘門本文 2026-11-04 起放在 utils/inline-scripts.ts（公開頁 CSP 要登記它的 sha256），元件直接引用。
  const gate = ANNI_INTRO_GATE_SCRIPT
  it('站內換頁再返回時 head 重新插入這支：頁面早就載完，不再蓋上深色（2026-12-24）', () => {
    expect(run({ effectiveType: '4g', downlink: 10 }, '', 'complete')).toBeUndefined()
    expect(run({ effectiveType: '4g', downlink: 10 }, '', 'interactive')).toBeUndefined()
  })
  it('元件放進 head 的就是這支閘門', () => {
    expect(read('../app/components/AnniversaryIntro.vue')).toContain('innerHTML: ANNI_INTRO_GATE_SCRIPT')
  })

  function run(connection?: object, cookie = '', readyState = 'loading', compact = false) {
    const dataset: Record<string, string> = {}
    runInNewContext(gate, {
      document: { documentElement: { dataset }, cookie, readyState },
      location: { hash: '' },
      matchMedia: (query: string) => ({ matches: compact && query === COMPACT_ENTRANCE_MEDIA }),
      sessionStorage: { getItem: () => null },
      navigator: { connection },
      setTimeout: () => 0
    })
    return dataset.anniIntro
  }

  it('沒有連線資訊（Safari／Firefox）或快速網路照常自動播', () => {
    expect(run()).toBe('pending')
    expect(run({ effectiveType: '4g', downlink: 10 })).toBe('pending')
  })
  it('30 天內看過（cookie ivy_seen_anni_intro=1）不自動播；別的 cookie 或同名前綴不算', () => {
    expect(run(undefined, 'ivy_seen_anni_intro=1')).toBeUndefined()
    expect(run(undefined, 'a=b; ivy_seen_anni_intro=1; c=d')).toBeUndefined()
    expect(run(undefined, 'xivy_seen_anni_intro=1; ivy_seen_anni_intro_x=1; ivy_seen_anni_intro=0')).toBe('pending')
  })
  it.each([
    { saveData: true }, { effectiveType: '3g' }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }
  ])('慢速或省流量不自動播：%j', (connection) => {
    expect(run(connection)).toBeUndefined()
    expect(run(connection, '', 'loading', true)).toBeUndefined()
  })
  it('頻寬估計的門檻只用在手機，和首頁首屏同一條規則：桌機剛開的 Chrome 回報 1.6 是預設值（2026-12-24）', () => {
    const connection = { effectiveType: '4g', downlink: 1.6 }
    expect(run(connection, '', 'loading', true)).toBeUndefined()
    expect(run(connection)).toBe('pending')
    for (const compact of [true, false]) expect(run(connection, '', 'loading', compact) === 'pending').toBe(heroMayAutoplay(false, connection, compact))
  })
})

describe('鍵盤焦點看得見', () => {
  it('米白膠囊裡的焦點框用膠囊字色，不是米白', () => {
    const css = read('../app/assets/css/studio.css')
    expect(css).toContain('body :is(.is-hero-page,.is-pill-nav) .header-pill :focus-visible {outline-color:var(--pill-fg)}')
    expect(css).not.toContain('.header-pill :focus-visible {outline-color:var(--paper)}')
  })
  it('加入行事曆選單的焦點有外框，高對比模式也有', () => {
    const calendar = read('../app/components/HomeEventCalendar.vue')
    expect(calendar).toContain('.hn-cal-menu a:focus-visible { outline: 2px solid var(--ivy-news-green); outline-offset: -2px; }')
    expect(calendar).not.toMatch(/\.hn-cal-menu a:focus-visible \{[^}]*outline: none/)
    expect(calendar).toContain('.hn-cal-menu a:focus-visible { outline-color: Highlight; }')
  })
})

describe('預約頁 LCP 圖', () => {
  it('第一張校區照 fetchpriority=high，網址帶校區時不給', () => {
    const form = read('../app/components/VisitForm.vue')
    expect(form).toContain(':fetchpriority="i === 0 && !routeCampus ? \'high\' : undefined"')
  })
})
