import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import manifest from '../app/generated/image-manifest.json'
import { ABOUT_HERO_SIZES, ADMISSION_HERO_ASPECT, ADMISSION_HERO_IMAGE, admissionHeroImage, CURRICULUM_HERO_SIZES, responsiveImage } from '../app/utils/responsive-image'

// 2026-09-26：內頁 hero 手機版是固定高度的帶、object-fit: cover，sizes 要寫實際顯示寬度。
// 常春藤環境頁 2026-09-28 改成手繪版，首屏照片不是滿版帶，改用 environmentHeroImage()（見 environment.spec.ts）；
// 入學資訊頁同日改成入學護照版，首屏照片是護照左頁的 4:3 照片欄，改用 admissionHeroImage()。
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const images = manifest as Record<string, { width: number; height: number }>

describe('內頁 hero 的 sizes', () => {
  // 2026-11-12：關於常春藤 hero 在電腦（901 以上）是標題右邊一個 6:5 的框，只露出照片右邊八成；900 以下在標題底下、和版心同寬。
  it('關於常春藤 hero 的 <img> 與預載共用 ABOUT_HERO_SIZES（sizes 不一致會多下載一張）', () => {
    expect(read('../app/composables/usePageSeo.ts')).toContain('aboutHeroAttrs(site.value.aboutPage)')
    expect(read('../app/components/AboutContent.vue')).toContain('aboutHeroAttrs(page)')
    // 母檔 3:2（使用者要沒裁過的寬圖當母檔）。6:5 的框比母檔窄：照片照框高畫滿，要畫的寬度＝框寬 × 1.25，sizes 要乘上去
    const { width, height } = images['about-hero']!
    expect(Math.abs(width / height - 3 / 2)).toBeLessThan(0.01)
    const css = read('../app/assets/css/about.css')
    expect(css).toMatch(/\.abh-hero-frame\{aspect-ratio:3\/2;/)
    expect(css).toContain('.abh-hero-frame{width:min(100%,max(400px,calc((100svh - 190px) * 1.2)));margin-left:auto;aspect-ratio:6/5}')
    // 右欄最寬約 695px（版心 1280、欄距 88、7/12）× 1.25 ≈ 869px；寫小了 DPR 2 會抓到小一級的圖而糊
    expect(css).toContain('.abh-hero{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);column-gap:var(--abh-gap);width:min(100% - 2 * var(--abh-gutter),1280px);margin-inline:auto}')
    // 2026-12-22：最前面多一條高密度手機（DPR 2.5 以上）的條件，寬度估成七成
    expect(ABOUT_HERO_SIZES).toBe('(max-width: 760px) and (min-resolution: 2.5dppx) calc((100vw - 40px) * .7), (max-width: 900px) calc(100vw - 40px), 880px')
  })

  // 2026-09-28 入學護照版：照片欄 4:3、object-fit: cover，原圖比 4:3 寬時要畫的寬度再乘上比例。
  it('入學資訊 hero 的 <img> 與預載共用 admissionHeroImage()，sizes 照護照照片欄的實際寬度寫', () => {
    const { width, height } = images[ADMISSION_HERO_IMAGE]!
    const factor = Number(Math.max(1, width / height / ADMISSION_HERO_ASPECT).toFixed(2))
    const dense = Number((factor * 0.7).toFixed(2))
    expect(admissionHeroImage().sizes).toBe(`(max-width: 760px) and (min-resolution: 2.5dppx) calc((100vw - 86px) * ${dense}), (max-width: 760px) calc((100vw - 86px) * ${factor}), ${Math.round(490 * factor)}px`)
    expect(read('../app/composables/usePageSeo.ts')).toContain("if (page === 'admission') return admissionHeroImage()")
    const component = read('../app/components/AdmissionContent.vue')
    expect(component).toContain('const hero = admissionHeroImage()')
    expect(component).toContain('<ResponsivePicture v-bind="hero"')
    expect(read('../app/assets/css/admission-passport.css')).toMatch(/\.ap-photo img \{[^}]*aspect-ratio: 4 \/ 3/)
  })

  // 2026-09-28 水彩版：特色教學 hero 不再是滿版照片帶，改成右欄的撕紙框（object-fit: cover）。
  it('特色教學 hero 的 <img> 與預載共用 CURRICULUM_HERO_SIZES，照框的實際顯示寬度寫', () => {
    expect(read('../app/composables/usePageSeo.ts')).toContain('curriculumHeroAttrs(site.value.curriculumPage)')
    expect(read('../app/components/CurriculumContent.vue')).toContain('curriculumHeroAttrs(page)')
    // 橫幅照片（2000×803）被裁成直一點的框，需要的寬度是「框高 × 寬高比」，不是框寬
    // 2026-11-12：最前面多一條高密度手機（DPR 2.5 以上）的條件，寬度估成七成（1.34 × .7 ≈ .94），390 寬 DPR3 挑 1200w 不挑 1600w
    const match = CURRICULUM_HERO_SIZES.match(/^\(max-width: 760px\) and \(min-resolution: 2\.5dppx\) calc\(\(100vw - (\d+)px\) \* ([\d.]+)\), \(max-width: 900px\) calc\(\(100vw - (\d+)px\) \* ([\d.]+)\), \d+px$/)
    expect(match).not.toBeNull()
    const [, densePad, denseFactor, pad, factor] = match!
    expect(densePad).toBe(pad)
    expect(Number(denseFactor)).toBeCloseTo(Number(factor) * 0.7, 2)
    // 390 寬 DPR3：(390 − 40) × .94 × 3 ≈ 987 → 1200w；DPR2 走原本那條：350 × 1.34 × 2 ≈ 938 → 1200w
    expect((390 - Number(densePad)) * Number(denseFactor) * 3).toBeLessThanOrEqual(1200)
  })

  // 2026-12-22：關於頁與入學頁的首屏照片套用高密度手機估七成（DESIGN.md 11-12 的規則）。挑小一級，但照片在框裡仍要有 2 倍以上密度。
  it('關於頁與入學頁：DPR 2.5 以上的手機挑小一級的照片，密度仍在 2 倍以上', () => {
    const heroes = [
      { name: 'about-hero', attrs: responsiveImage('about-hero', ABOUT_HERO_SIZES), drawn: (width: number) => width - 40 },
      { name: ADMISSION_HERO_IMAGE, attrs: admissionHeroImage(), drawn: (width: number) => (width - 86) * Number(Math.max(1, images[ADMISSION_HERO_IMAGE]!.width / images[ADMISSION_HERO_IMAGE]!.height / ADMISSION_HERO_ASPECT).toFixed(2)) }
    ]
    for (const { name, attrs, drawn } of heroes) {
      const widths = attrs.srcset!.split(', ').map((candidate) => Number(candidate.match(/ (\d+)w$/)![1]))
      const pick = (needed: number) => widths.find((width) => width >= needed) ?? widths.at(-1)!
      const [, pad, factor] = attrs.sizes!.match(/^\(max-width: 760px\) and \(min-resolution: 2\.5dppx\) calc\(\(100vw - (\d+)px\) \* ([\d.]+)\)/)!
      for (const [viewport, dpr] of [[360, 3], [375, 3], [390, 3], [393, 2.75], [412, 2.625], [430, 3]] as const) {
        const chosen = pick((viewport - Number(pad)) * Number(factor) * dpr)
        expect(chosen, `${name} ${viewport}@${dpr}`).toBeLessThanOrEqual(pick(drawn(viewport) * dpr))
        expect(chosen / drawn(viewport), `${name} ${viewport}@${dpr} 的密度`).toBeGreaterThanOrEqual(2)
      }
      expect(pick((390 - Number(pad)) * Number(factor) * 3), name).toBe(800)
      expect(pick(drawn(390) * 3), name).toBe(1200)
    }
  })

  it('找不到素材時不丟例外（CMS 代號是 __proto__ 也一樣）', () => {
    expect(responsiveImage('__proto__').srcset).toBeUndefined()
    expect(responsiveImage('not-a-real-image').src).toBe('/assets/not-a-real-image.webp')
  })
})
