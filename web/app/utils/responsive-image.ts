import manifest from '../generated/image-manifest.json'

/** manifest 的一個寬度候選；照片多一個同寬的 `avif`（scripts/optimize-site-images.py，比同寬 WebP 小一成以上才有）。 */
interface ImageCandidate { src: string; width: number; avif?: string }
interface ImageInfo { width: number; height: number; candidates: ImageCandidate[] }

/**
 * `responsiveImage()` 的輸出：綁到 `<img>` 的 src／srcset／sizes，再加照片才有的 `avifSrcset`。
 * `avifSrcset` 不是 `<img>` 的屬性，只能綁到 `<ResponsivePicture>`（它會拆成 `<source type="image/avif">`）；
 * 直接 `v-bind` 到原生 `<img>` 會變成 `avifsrcset="…"`。
 */
export interface ResponsiveImageAttrs {
  src: string
  width: number | undefined
  height: number | undefined
  srcset: string | undefined
  sizes: string | undefined
  avifSrcset?: string
}

/**
 * 首頁 hero 圖：首屏明亮版（DESIGN.md 2026-09-16）在所有斷點都是滿版
 * 照片（`.studio-hero-image{position:absolute;inset:0}`），Playwright 實測
 * 390 與 1440 的 img 都等於視窗寬，所以 sizes 就是 100vw。
 * `<img sizes>` 與 usePageSeo 的 `<link rel=preload imagesizes>` 必須用
 * 同一份，否則預載與實際選到的候選檔會不同、多下載一張。
 */
export const HOME_HERO_SIZES = '100vw'

/**
 * 入學資訊頁首屏照片；2026-09-28 入學護照版起不是滿版，見 admissionHeroImage()。
 * 2026-11-12 早上曾換成逆光女孩 admission-hero，同日使用者要改回「早安」兩個男孩手牽手；
 * 逆光女孩移到「新生準備」02 快樂曲的縮圖（AdmissionContent.vue PHASE_PHOTOS）。
 * 2026-11-13 首頁「早安入園」拍立得換照（day-hello 改成背書包牽手走進校園），這裡要留兩個男孩，
 * 所以另立代號 admission-hello（母檔就是換照前的 day-hello），兩處不再共用同一張。
 */
export const ADMISSION_HERO_IMAGE = 'admission-hello'

/**
 * 常春藤環境頁首屏照片的橫幅母檔（2026-12-22 起 2400×1143、2.1:1；後台「常春藤環境頁」顯示的內建照片也是這張）。
 * 2026-11-17「拱窗打開」起，901 以上的首屏是一幅橫的大畫面（桌機釘住時從右邊一扇拱窗打開成整幕），用的就是這張。
 */
export const ENVIRONMENT_HERO_IMAGE = 'env-hero-hug'
/**
 * 900 以下（手機、平板）首屏只有一扇直的拱窗，載入的是這張裁好的直幅（2026-11-13）：拱窗只看得到橫幅的一小塊，
 * 手機 DPR3 卻要為了它下載整張橫幅（AVIF 94 KB）；裁好的直幅 800×1000 是 56 KB，首屏照片（LCP）少載四成。
 * 2026-12-22 起直幅不從橫幅裁，改從同一張原檔另外裁：直的窗看得到孩子整個上半身，不是橫幅裡的半身特寫。
 * 原檔是園方雲端「照片／20260123 外師戶外課／2026戶外外師課-9032.jpg」（6598×4399），範圍用原圖寬、高的比例記：
 * - 橫幅：左 0、上 .070、寬 .82、2.1:1。桌機一開始只露出橫幅的 50%–84%（那扇小拱窗），主角的臉要落在 60%–70%；
 *   比例不能大於 2.15:1（框最瘦的時候），否則左右會被裁、sizes 的倍率也會變。
 * - 直幅：左 .315、上 .02、寬 .49、0.8:1。
 * 換內建照片時兩張一起換、存成 q95 的母檔，再跑 `python3 scripts/optimize-site-images.py --only env-hero-hug env-hero-hug-arch`。
 */
export const ENVIRONMENT_HERO_ARCH_IMAGE = 'env-hero-hug-arch'

/**
 * 首屏照片的兩種框（environment.css 的 `.renv-hw-photo`，都是 object-fit: cover）與各自的 sizes。
 * 頁面的 <picture> 與 usePageSeo 的預載都從這裡取（media-image.ts 的 environmentHeroSources／environmentHeroPreloads），兩邊才會挑到同一個檔。
 * - 901 以上：橫的大畫面，框＝版心（最寬 1200）扣掉左右各 12px 的赤陶框邊，最瘦 2.15:1（視窗矮時更扁）。
 *   版心＝min(1200px, 89vw)（左右留白 5.5vw），1348 以上固定 1176px。比 2.15:1 更寬的照片照框高畫滿，要畫的寬度乘上倍率。
 * - 900 以下：一扇拱窗，寬＝min(版心, 460) − 20，高 240–470（跟著視窗高），最瘦約 0.7:1；比它寬的照片照窗高畫滿。
 *   500 以下窗寬約「視窗 − 60px」，以上最寬 440px。內建的直幅是 0.8:1，倍率 1.14。
 */
export const ENVIRONMENT_HERO_WIDE_MEDIA = '(min-width: 901px)'
export const ENVIRONMENT_HERO_ARCH_MEDIA = '(max-width: 900px)'
export const ENVIRONMENT_HERO_WIDE_ASPECT = 2.15
export const ENVIRONMENT_HERO_ARCH_ASPECT = 0.7
/** factor＝照片寬高比 ÷ 框的寬高比（至少 1）：照片比框寬時，要畫的寬度是框寬乘上它。 */
export function environmentHeroFactor(width: number | undefined, height: number | undefined, frameAspect: number): number {
  return width && height ? Number(Math.max(1, width / height / frameAspect).toFixed(2)) : 1
}
export function environmentHeroWideSizes(factor: number) {
  return `(min-width: 1348px) ${Math.round(1176 * factor)}px, ${ENVIRONMENT_HERO_WIDE_MEDIA} calc((89vw - 24px) * ${factor})`
}
export function environmentHeroArchSizes(factor: number) {
  return `(max-width: 500px) calc((100vw - 60px) * ${factor}), ${Math.round(440 * factor)}px`
}
function builtinInfo(name: string): ImageInfo | undefined {
  return Object.hasOwn(manifest, name) ? (manifest as Record<string, ImageInfo>)[name] : undefined
}
/** 內建照片、900 以下的拱窗：裁好的直幅。<picture> 裡的 <img> 用這一份。 */
export function environmentHeroImage() {
  const info = builtinInfo(ENVIRONMENT_HERO_ARCH_IMAGE)
  return responsiveImage(ENVIRONMENT_HERO_ARCH_IMAGE, environmentHeroArchSizes(environmentHeroFactor(info?.width, info?.height, ENVIRONMENT_HERO_ARCH_ASPECT)))
}
/** 內建照片、901 以上的大畫面：橫幅母檔。<picture> 裡帶 media 的 <source> 用這一份。 */
export function environmentHeroWideImage() {
  const info = builtinInfo(ENVIRONMENT_HERO_IMAGE)
  return responsiveImage(ENVIRONMENT_HERO_IMAGE, environmentHeroWideSizes(environmentHeroFactor(info?.width, info?.height, ENVIRONMENT_HERO_WIDE_ASPECT)))
}

/** DPR 2.5 以上的手機：照片寬度估成七成，照片仍有 2 倍以上密度、檔案少約四成（DESIGN.md 2026-10-05、11-12）。 */
const DENSE_PHONE_MEDIA = '(max-width: 760px) and (min-resolution: 2.5dppx)'
const DENSE_PHONE_RATIO = 0.7

/**
 * 入學資訊頁（2026-09-28 入學護照版）的首屏照片是護照左頁的 4:3 照片欄（admission-passport.css 的
 * `.ap-photo img`），object-fit: cover；原圖比 4:3 寬時左右被裁，要畫的寬度＝欄寬 × (原圖寬高比 ÷ 4/3)。
 * 桌機欄寬約 480px（護照最寬 1240、左右頁 1:1.08、頁內留白 40、相框 8＋1）；760px 以下護照只剩一頁，
 * 欄寬＝視窗 − 86px（外框 8×2、頁內 18×2、相框 9×2、護照左右留白 8×2）。頁面 <img> 與 usePageSeo 的預載共用。
 * 2026-12-22：DPR 2.5 以上的手機把寬度估成七成（同特色教學 hero、預約頁校區卡，規則見 DESIGN.md「第三方腳本等整頁載完才載」
 *   一節的最後第二條），390 寬 DPR3 從 1200w（56 KB）改挑 800w（32 KB）。DPR 2 與桌機照舊。
 */
export const ADMISSION_HERO_ASPECT = 4 / 3
export function admissionHeroImage() {
  const info = Object.hasOwn(manifest, ADMISSION_HERO_IMAGE) ? (manifest as Record<string, ImageInfo>)[ADMISSION_HERO_IMAGE] : undefined
  const factor = Number((info ? Math.max(1, info.width / info.height / ADMISSION_HERO_ASPECT) : 1).toFixed(2))
  const dense = Number((factor * DENSE_PHONE_RATIO).toFixed(2))
  return responsiveImage(ADMISSION_HERO_IMAGE, `${DENSE_PHONE_MEDIA} calc((100vw - 86px) * ${dense}), (max-width: 760px) calc((100vw - 86px) * ${factor}), ${Math.round(490 * factor)}px`)
}

/**
 * 首頁「孩子的一天」拍立得照片的 sizes（DayMomentCard.vue；2026-11-13 Playwright 實測 320–1920 寬）。
 * 相框是正方形、object-fit: cover，寬度：
 * - 760px 以下：卡片佔版心（視窗 − 40px）的 84%、相紙左右各留 7% → 0.7224 ×（視窗 − 40px）（390 寬 253px、760 寬 520px）。
 * - 761–1100px：兩欄，0.42 ×（視窗 − 104px）（761 寬 276px、1100 寬 418px）。
 * - 1101px 以上：卡片最寬 460px → 386.4px。
 * 橫幅照片是照框高畫滿、左右被裁，要畫的寬度＝框寬 × 原圖寬高比（4:3 是 1.33 倍）；正方形與直幅就是框寬。
 * 原本整段寫 `(max-width: 760px) 100vw, 540px`：手機高估約 1.5 倍、桌機 1.4 倍，正方形照片在 DPR 3 手機抓到
 * 1200w（素材庫照片抓到 1600 的大圖），其實 800w／960 的中圖就夠。4:3 的照片算出來接近原本的數字，多數寬度選到的檔不變。
 * WebGL 紙張（paperPrints.ts）的貼圖直接用這張 <img>，所以這裡只能估準、不能低估。
 */
export function dayPrintSizes(width: number | undefined, height: number | undefined): string {
  const aspect = width && height ? Math.max(1, width / height) : 1
  // 無條件進位到千分位：寧可多估 0.1%，不要因為四捨五入少估。
  const factor = (frame: number) => Math.ceil(Number((frame * aspect * 1000).toFixed(6))) / 1000
  return `(max-width: 760px) calc((100vw - 40px) * ${factor(0.7224)}), (max-width: 1100px) calc((100vw - 104px) * ${factor(0.42)}), ${Math.ceil(386.4 * aspect)}px`
}

/** 特色教學頁 hero；頁面 <img> 與 usePageSeo 預載共用（sizes 見 CURRICULUM_HERO_SIZES）。 */
export const CURRICULUM_HERO_IMAGE = 'cur-hero'

/**
 * 特色教學頁 hero 的 sizes（2026-09-28 水彩版）：照片不再滿版，是右欄的撕紙框、object-fit: cover。
 * 照片比框寬，需要的寬度是「框高 × 寬高比」，不是框寬。2026-11-03 換成 2048×1152 的彩虹傘（16:9，原本 2000×803 是 2.49）：
 * - 901px 以上：框高 min(64vh, 600px)、欄寬最多約 530px，一定是高度撐滿 → 最多 600 × 1.78 ≈ 1067px → 1070px。
 * - 900px 以下：框改成 4:3、寬 = 視窗減左右留白（20px × 2），需要寬度 = 框寬 × (16/9 ÷ 4/3) ≈ 1.34 × 框寬
 *   （390 寬約 469px）。761–900 寬的留白較寬、橫拿手機的照片改在右欄，這個寫法只會高估、不會變糊。
 *   2026-09-29 以前寫成以視窗寬算的 vw，340–370 寬的 DPR2 手機會多抓一級。
 * 2026-11-12：DPR 2.5 以上的手機把寬度估成七成（做法同預約頁校區卡，VisitForm.vue），390 寬 DPR3 從 1600w（181 KB）
 *   改挑 1200w（122 KB）；照片在框裡仍有約 2.5 倍密度。這張是手機的 LCP，六頁裡原本最大。DPR 2 與桌機照舊。
 */
export const CURRICULUM_HERO_SIZES = '(max-width: 760px) and (min-resolution: 2.5dppx) calc((100vw - 40px) * .94), (max-width: 900px) calc((100vw - 40px) * 1.34), 1070px'

/** 關於常春藤頁 hero；頁面 <img> 與 usePageSeo 預載共用（sizes 見 ABOUT_HERO_SIZES）。 */
export const ABOUT_HERO_IMAGE = 'about-hero'

/**
 * 關於常春藤頁 hero 的 sizes。母檔 3:2（2000×1333，修圖版）。
 * - 901px 以上（2026-11-12）：右欄一個 6:5 的框，照片照框高畫滿、只露出右邊八成（左邊裁到木柱為止），
 *   所以要畫的寬度是框寬 × 1.25。框最寬約 695px（版心 1280、欄距 88、右欄 7/12）→ 869px，寫 880px。
 * - 900px 以下：標題底下一張和版心同寬的照片（701–900 裁成 2:1、700 以下 3:2，都是照框寬畫滿），寫「視窗 − 40px」。
 * - 2026-12-22：DPR 2.5 以上的手機把寬度估成七成（同特色教學 hero），390 寬 DPR3 從 1200w（82 KB）改挑 800w（48 KB）。
 *   428 寬以上的 DPR3 手機（iPhone Plus、Pro Max）算出來剛好超過 800，仍挑 1200w；再壓低會不到 2 倍密度。
 * 2026-11-11 是各寬度都和版心同寬（(max-width: 1408px) calc(100vw − 40px), 1280px）；
 * 2026-11-10 是右欄一張 4:3（母檔裁成 1600×1200），(max-width: 900px) calc(100vw − 40px), 700px；
 * 2026-11-03～11-10 是 3:2 卡紙（有卡紙框），calc(100vw − 68px), 560px；
 * 2026-10-30～11-02 是 2000×803 創辦人橫幅裁 4:3，calc((100vw − 60px) × 1.53), 940px。
 */
export const ABOUT_HERO_SIZES = '(max-width: 760px) and (min-resolution: 2.5dppx) calc((100vw - 40px) * .7), (max-width: 900px) calc(100vw - 40px), 880px'

export function responsiveImage(name: string, sizes = '100vw'): ResponsiveImageAttrs {
  // 只查 manifest 自己的鍵：CMS 代號若是 `__proto__`、`constructor`，
  // 一般物件會查到原型，接著 candidates.map 丟例外讓整頁渲染失敗。
  const found = Object.hasOwn(manifest, name) ? (manifest as Record<string, ImageInfo>)[name] : undefined
  const info = found && Array.isArray(found.candidates) ? found : undefined
  const attrs: ResponsiveImageAttrs = {
    src: `/assets/${name}.webp`,
    width: info?.width,
    height: info?.height,
    srcset: info?.candidates.map((candidate) => `${candidate.src} ${candidate.width}w`).join(', '),
    sizes: info ? sizes : undefined
  }
  // AVIF 的 srcset 要和 WebP 的寬度級距完全相同：有的寬度 AVIF 沒省到一成（沒有 avif 欄位），
  // 就沿用那個寬度的 WebP 網址——看得懂 AVIF 的瀏覽器一定看得懂 WebP。整張圖都沒有 AVIF（線稿、去背、插畫）就不放這個鍵。
  if (info?.candidates.some((candidate) => candidate.avif)) {
    attrs.avifSrcset = info.candidates.map((candidate) => `${candidate.avif ?? candidate.src} ${candidate.width}w`).join(', ')
  }
  return attrs
}

/**
 * 首屏照片的 `<link rel="preload" as="image">`（usePageSeo）。`<img sizes>` 與這裡的 imagesizes 用同一份。
 * 照片有 AVIF 時預載 AVIF 那組 srcset 並標 `type="image/avif"`：不支援 AVIF 的瀏覽器會略過這個預載、
 * 照舊由 `<img>` 載 WebP；支援的瀏覽器預載到的才會是 `<picture>` 實際選中的那一檔。
 */
export function heroPreloadLink(hero: { src: string; srcset?: string; sizes?: string; avifSrcset?: string }) {
  return {
    rel: 'preload' as const,
    as: 'image' as const,
    href: hero.src,
    imagesrcset: hero.avifSrcset ?? hero.srcset,
    imagesizes: hero.sizes,
    ...(hero.avifSrcset ? { type: 'image/avif' } : {}),
    fetchpriority: 'high' as const
  }
}
