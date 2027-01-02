<script setup lang="ts">
// 特色教學頁主體（/curriculum）。
// 2026-09-26 從兩個舊官網搬來：01 四個年段、02 七個課程方向取自機構站 ivykidschool.com「教學特色 Course」；
// 04 五件事取自義華校 ivykids.tw「課程特色」（照片是義華校的，2026-10-30 起大肌肉時間改用足球賽照片；
// 同日操作教具、美感創作換成義華校 NAS 素材庫的才藝課積木與剪紙，原本只有 1000px）。各項目是舊站原文，只修錯字與標點；
// 未經園方確認的宣傳語（高雄獨家、大推）不搬。
// 2026-09-28 改成水彩版（使用者選 C，mock：design/curriculum-watercolor-mockup-20260928）：
// 不再共用 admission.css 的 adm-*；拿掉預約參觀（使用者要求）；新增 03 兒童美術館（機構站「常春藤兒童美術館」
// 相簿）、螺旋式課程（機構站「關於常春藤」）、結尾的教學理念（義華站「關於常春藤」）。
// 水彩層由 useWatercolor 在瀏覽器端畫（data-wash／data-blot／.cur-frame），伺服器端輸出的是乾淨的紙面與照片。
// 2026-10 起文字與照片改讀後台「特色教學頁」（curriculum_page，預設＝fixture 的 curriculumPage，
// 一字不差）。章節數量、英文小字、年段名稱與年齡、顏料、版面位置與內建照片仍寫在這裡，
// 清單照索引和後台的固定項目一一對應。
import { curriculumHeroAttrs } from '~/utils/media-image'
import { punctuationBreaks } from '~/utils/phrase'
import { pageMarkedLines, pagePhotoAlt, pagePhotoAttrs, pagePhotoStyle, pageTitleLines, withPhotoStyle } from '~/utils/page-content'
import type { CurriculumPageContent } from '~/types/site-content'
import type { Pigment } from '~/utils/watercolor'

const props = defineProps<{ page: CurriculumPageContent }>()

// 班別與年齡同入學資訊頁：當年 9 月 1 日（含）以前滿幾歲（utils/admission-classes.ts）。
// 顏料團一歲比一歲大（scale），數字也跟著長。標語與說明在後台。
const YEARS = [
  { age: 2, name: '幼幼班', pigment: 'mint', scale: 0.6 },
  { age: 3, name: '小班', pigment: 'sky', scale: 0.72 },
  { age: 4, name: '中班', pigment: 'sun', scale: 0.86 },
  { age: 5, name: '大班', pigment: 'orange', scale: 1 }
] satisfies { age: number, name: string, pigment: Pigment, scale: number }[]

// 照片取自機構站的課程照（圓形裁切，這裡裁內接 4:3）；校別不明，不標。品德培養沒有照片，改成印在一片橙色顏料上的引言。
// layout 對應 curriculum.css 的錯落排法；wash 是照片背後那團顏料（格式見 utils/watercolor.ts 的 parseWash）。
// alt 是內建照片的說明；後台換了照片就用後台的說明。
// 2026-11-10 課程活動換成園方雲端「20250317 種苗校外教學」種苗_-6676（3526×2355，母檔裁 x700–3100、y0–1800 → 1600×1200），
// 捧著種子大笑的女孩；4:5 位置 38% 讓兩隻手和臉都在框內，平板與手機 4:3 不裁切。10-30 那張濕地指樹林的照片不用了。
// 2026-11-03 統整課程、多元文化、自主學習改用園方雲端「115招生照片」（推測崇德校、待園方確認，校別不標；原檔被 LINE 壓到 1477×1108，
// 母檔照原尺寸不放大）：統整 4:5 置中是拉吊環、爬繩梯、盪鞦韆的孩子；多元文化 25% 讓外師和圍坐的孩子都在框內。
// 同日自主學習再換成明華校 FB 粉專的外師科學課（2024-09-28 貼文，原圖 2048×1365，母檔置中裁 4:3）。
// 手機（760px 以下）課程方向是兩欄，一張約 45vw；藝術共創獨占一列。
const DIRECTION_SIZES = '(max-width: 760px) 45vw, (max-width: 1100px) 50vw, 520px'
const DIRECTIONS = [
  { key: 'cognitive', image: 'cur-cognitive', alt: '孩子們圍在桌邊一起翻看繪本', wash: 'sun,.58,.62,.6,.6' },
  { key: 'integrated', image: 'cur-integrated', alt: '孩子們在戶外遊具上拉吊環、爬繩梯、盪鞦韆', wash: 'mint,.44,.6,.66,.56', position: '50% 50%' },
  { key: 'multicultural', image: 'cur-multicultural', alt: '外籍老師坐在教室地板上，拿著動物模型和動物圖卡，孩子們圍坐著笑', wash: 'sky,.56,.58,.66,.56', position: '25% 50%' },
  { key: 'quote' },
  { key: 'autonomy', image: 'cur-autonomy', alt: '男孩握著滴管，把顏色一滴滴加進桌上的水杯，老師在身後扶著他', wash: 'sun,.46,.6,.62,.6' },
  { key: 'activities', image: 'cur-activities', alt: '戶外教學到苗圃，女孩捧著種子仰頭大笑', wash: 'mint,.56,.6,.66,.56', position: '38% 42%' },
  { key: 'art', image: 'cur-art', alt: '孩子們一起在大塊布上塗顏色', wash: 'orange,.4,.6,.56,.62,.024,40|sky,.95,.2,.2,.3,.03,26', sizes: '(max-width: 1100px) 100vw, 800px' }
] satisfies { key: string, image?: string, alt?: string, wash?: string, position?: string, sizes?: string }[]

// 作品照片取自機構站「常春藤兒童美術館」相簿（原圖 4608×3456，依 EXIF 轉正後縮到長邊 1600）。
// 沒放的：字母珠球（字母可能拼出孩子名字）、綠色膠帶畫（有手寫字）。替代文字描述作品本身。
// tall＝直幅（3:4）。手機橫滑每件等高（curriculum.css 的 --art-h，上限 60vw）：直幅寬 45vw、橫幅 80vw，sizes 分開給。
const GALLERY_SIZES = '(max-width: 760px) 80vw, (max-width: 1100px) 24vw, 300px'
const GALLERY_SIZES_TALL = '(max-width: 760px) 45vw, (max-width: 1100px) 24vw, 300px'
const GALLERY = [
  { image: 'cur-gallery-canvas-yellow', alt: '黃色畫布上，用橘、白、紅色畫的人物和愛心', wash: 'orange,.55,.56,.58,.54', tall: true },
  { image: 'cur-gallery-clay-ball', alt: '塗成藍紫色、黏滿黏土小裝飾的球', wash: 'sky,.5,.56,.58,.56' },
  { image: 'cur-gallery-tote', alt: '用紅、藍、綠色點畫的帆布袋', wash: 'mint,.5,.56,.58,.54', tall: true },
  { image: 'cur-gallery-plane-pink', alt: '塗成粉紅色的木頭雙翼飛機', wash: 'sun,.5,.6,.58,.56' },
  { image: 'cur-gallery-tee', alt: '染上粉紅與黃色的 T 恤', wash: 'mint,.5,.56,.58,.54' },
  { image: 'cur-gallery-canvas-blue', alt: '藍綠色畫布上，用藍色線條和紅色圈圈畫的人', wash: 'sun,.5,.56,.58,.54', tall: true },
  { image: 'cur-gallery-tape', alt: '撕掉膠帶後留下白色線條的粉紅色畫', wash: 'orange,.5,.56,.58,.54' },
  { image: 'cur-gallery-plane-dots', alt: '點滿藍色與彩色小點的木頭雙翼飛機', wash: 'sky,.5,.6,.58,.56' }
] satisfies { image: string, alt: string, wash: string, tall?: boolean }[]

// 義華校的五件事，一件配一種顏料。
// 照片後的顏料 2026-10-13 往上收（中心 .56–.6→.5、上下半徑 .6→.5，左右放寬 .64→.7）：原本往下暈到編號，01 天藍、03 橙的編號顏料團和底下同色顏料糊成一片。
const DAILY = [
  { image: 'cur-daily-calm', alt: '孩子們閉上眼睛，雙手合十靜下心來', pigment: 'sky', wash: 'sky,.56,.5,.7,.5' },
  // 2026-11-03 教具操作改用明華校 FB 粉專的雷射光木框（2025-01-09 貼文，老師自製的教具；原圖 2048×1382，母檔置中裁 8:5）
  { image: 'cur-daily-materials', alt: '孩子們圍在木框邊，看綠色雷射光打到小鏡子上再反射出去', pigment: 'sun', wash: 'sun,.46,.5,.7,.5' },
  // 2026-11-14 美感創作改用 Drive「官網」資料夾的戶外滾筒畫（義華校手機原檔 5712×4284，置中偏上裁 8:5 → 1600×1000，母檔去 EXIF）
  { image: 'cur-daily-art', alt: '兩個穿罩衣的小小孩站在草地上，拿滾筒刷在紙板上塗顏色', pigment: 'orange', wash: 'orange,.56,.5,.7,.5' },
  // 2026-11-04 閱讀素養改用崇德校 FB 粉專的圖書室（2025-07-03 貼文；FB 原圖 1280×960，母檔置中裁 8:5 → 1280×800）
  { image: 'cur-daily-reading', alt: '孩子們坐在圖書室的彩色坐墊上，各自翻開一本繪本，身後整面書櫃擺滿童書', pigment: 'mint', wash: 'mint,.46,.5,.7,.5' },
  // 2026-11-03 大肌肉時間改用「115招生照片」的足球課（4:3 原檔裁成 8:5、垂直取 60%）
  { image: 'cur-daily-motor', alt: '三個孩子在草地上練足球，把球停進紅色圈圈，旁邊排著三角錐', pigment: 'leaf', wash: 'leaf,.56,.5,.7,.5' }
] satisfies { image: string, alt: string, pigment: Pigment, wash: string }[]

// 03、04 各收一張寬幅照片（2026-10-30 從義華校 NAS 素材庫挑）：美術館接全校在廣場的地板畫空拍，
// 五件事接果嶺公園親子放風箏。只是內建照片，後台沒有對應欄位；兩張的圖說 2026-11-03 依使用者要求拿掉。桌機 16:9 不裁，手機 4:3。
// 2026-11-04 五件事這張依使用者要求換掉放風箏，改用園方雲端「STEAM人造雪」（2024-12-13，4759×3188 置中裁 16:9 → 2000×1125）；
// 代號 cur-kite 沿用不改名。三個孩子在正中，手機 4:3 置中只切掉左右邊緣入鏡的孩子。
const FLOOR = { image: 'cur-floor-painting', alt: '從空中往下拍，孩子們散坐在綠色廣場上，用粉筆畫滿彩色圖案', wash: 'sun,.5,.5,.7,.6,.024,40', position: '50% 50%' }
const KITE = { image: 'cur-kite', alt: '三個孩子坐在操場的人造雪堆旁，捧起一把雪笑開了', wash: 'leaf,.4,.5,.7,.6,.024,40', position: '50% 50%' }
const BAND_SIZES = '(max-width: 1100px) 100vw, 1000px'

// 教學理念五項各配一種顏料（文字在後台）。
const BELIEF_PIGMENTS = ['orange', 'sky', 'sun', 'mint', 'leaf'] satisfies Pigment[]

// 章節索引＝一排顏料盤，顏色跟各段主色一致；名稱與小字在後台。
const CHAPTERS = [
  { id: 'years', no: '01', pigment: 'mint', tilt: -8 },
  { id: 'directions', no: '02', pigment: 'sun', tilt: 10 },
  { id: 'gallery', no: '03', pigment: 'orange', tilt: -4 },
  { id: 'daily', no: '04', pigment: 'sky', tilt: 14 }
] satisfies { id: string, no: string, pigment: Pigment, tilt: number }[]

// 2026-11-03 首屏改用明華校 FB 粉專的彩虹傘（2026-04-01 貼文，原圖 2048×1152）；原本的雙手合十和五件事「靜心」同一個主題，左緣還有孩子戴口罩。
const HERO_ALT = '大人們撐起一大片彩虹傘，穿園服的女孩從底下笑著跑出來'
const YEARS_ALT = '穿園服的老師彎著腰護在綁雙馬尾的小女孩身後，兩人都笑著'

const heroLines = computed(() => pageMarkedLines(props.page.heroTitle, props.page.heroHighlight))
const chapters = computed(() => CHAPTERS.map((look, i) => ({ ...look, ...props.page.chapters[i]! })))
const years = computed(() => YEARS.map((look, i) => ({ ...look, ...props.page.years[i]! })))
const directions = computed(() => DIRECTIONS.map((look, i) => ({ ...look, ...props.page.directions[i]! })))
const gallery = computed(() => GALLERY.map((look, i) => ({ ...look, ...props.page.gallery[i]! })))
const daily = computed(() => DAILY.map((look, i) => ({ ...look, ...props.page.daily[i]! })))

// 手機只有美術館橫滑（760px 以下，見 curriculum.css；2026-11-11 起課程方向、五件事改直排）。
// 底下一排進度條（2026-11-16 取代「1 / 8　左右滑動」）：只露出下一件的邊，看不出後面還有幾件。
// 捲動時找左緣最靠近清單起點的那一件；點某一段就捲到那一件。桌機清單不橫捲、進度條也不顯示。
// 清單尾端留一段空白（curriculum.css 的 .cur-art-wall::after），最後一件也停得到起點、左邊不再露出上一件的殘邊；
// 留白寬度要用最後一件的寬高比算，後台換了照片就照新照片，量不到寬高時當 4:3。
const galleryRail = ref<HTMLElement | null>(null)
const galleryAt = ref(1)
const galleryTail = computed(() => {
  const last = gallery.value.at(-1)
  if (!last) return undefined
  const { width, height } = pagePhotoAttrs(last.image, last.photo, GALLERY_SIZES)
  return { '--art-last-ratio': width && height ? Number((width / height).toFixed(4)) : 1.3333 }
})
function onGalleryScroll(event: Event) {
  const rail = event.currentTarget as HTMLElement
  const items = Array.from(rail.children) as HTMLElement[]
  if (!items.length) return
  if (rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2) { galleryAt.value = items.length; return }
  const start = rail.scrollLeft + items[0]!.offsetLeft
  let best = 0
  items.forEach((el, i) => { if (Math.abs(el.offsetLeft - start) < Math.abs(items[best]!.offsetLeft - start)) best = i })
  galleryAt.value = best + 1
}
function showArt(index: number) {
  const rail = galleryRail.value
  const items = rail ? Array.from(rail.children) as HTMLElement[] : []
  const target = items[index]
  if (!rail || !target) return
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
  rail.scrollTo({ left: target.offsetLeft - items[0]!.offsetLeft, behavior: smooth ? 'smooth' : 'auto' })
}

const root = ref<HTMLElement | null>(null)
useWatercolor(root)
</script>

<template>
  <main id="main" ref="root" tabindex="-1" class="cur" data-cta-entry="curriculum">
    <div class="cur-grain" aria-hidden="true" />

    <section class="cur-hero" data-track-section="hero" aria-labelledby="curriculum-title">
      <canvas class="cur-wash" aria-hidden="true" />
      <div class="cur-wrap cur-hero-grid">
        <!-- 橙色小顏料 2026-10-13 從左下移到右上：原本墊在首屏提醒底下，提醒字對比只剩 3.2–4.3:1、金色圓點看不見 -->
        <div class="cur-hero-copy" data-wash="sun,.3,.44,.6,.5,.024,42|orange,.92,.06,.12,.1,.03,26">
          <p v-if="page.heroEyebrow" class="cur-eyebrow">{{ page.heroEyebrow }}</p>
          <h1 id="curriculum-title"><template v-for="(line, i) in heroLines" :key="i"><br v-if="i">{{ line.before }}<span v-if="line.mark" class="cur-swash"><span class="cur-blot cur-swash-paint" data-blot="orange" aria-hidden="true" />{{ line.mark }}</span>{{ line.after }}</template></h1>
          <p v-if="page.heroLede" class="cur-lede"><template v-for="(part, k) in punctuationBreaks(page.heroLede)" :key="k"><wbr v-if="k">{{ part }}</template></p>
          <p v-if="page.heroNotice" class="cur-notice">{{ page.heroNotice }}</p>
        </div>
        <figure class="cur-hero-photo cur-frame" data-wash="mint,.6,.58,.6,.54,.03,40|sky,.98,.04,.26,.2,.034,30">
          <ResponsivePicture v-bind="withPhotoStyle(curriculumHeroAttrs(page), page.heroPhoto)" :alt="pagePhotoAlt(HERO_ALT, page.heroPhoto, page.heroPhotoAlt)" loading="eager" fetchpriority="high" />
        </figure>
      </div>
      <nav class="cur-wrap cur-index" aria-label="本頁章節">
        <a v-for="chapter in chapters" :key="chapter.id" :href="`#${chapter.id}`" :style="{ '--tilt': `${chapter.tilt}deg` }">
          <span class="cur-pan" aria-hidden="true"><span class="cur-blot" :data-blot="chapter.pigment" /><span class="cur-num" lang="en">{{ chapter.no }}</span></span>
          <span class="cur-index-copy"><b>{{ chapter.label }}</b><span>{{ chapter.hint }}</span></span>
        </a>
      </nav>
    </section>

    <!-- 01 四個年段：四團顏料一歲比一歲大 -->
    <section id="years" data-track-section="years" class="cur-sec cur-years" aria-labelledby="years-title">
      <canvas class="cur-wash" aria-hidden="true" />
      <div class="cur-wrap">
        <div class="cur-years-head" data-reveal>
          <div>
            <p class="cur-kicker"><span class="cur-num" lang="en">01</span></p>
            <h2 id="years-title" class="cur-title"><template v-for="(line, i) in pageTitleLines(page.yearsTitle)" :key="i"><br v-if="i">{{ line }}</template></h2>
            <!-- 內文在標點後面放 <wbr>（utils/phrase.ts 的 punctuationBreaks）：樣式是 keep-all，Safari 沒有 <wbr> 就不會在標點後換行（2026-12-24）。 -->
            <p class="cur-text"><template v-for="(part, k) in punctuationBreaks(page.yearsText)" :key="k"><wbr v-if="k">{{ part }}</template></p>
            <p class="cur-spiral"><span class="cur-blot" data-blot="sky" aria-hidden="true" /><b>{{ page.spiralLabel }}</b><template v-for="(part, k) in punctuationBreaks(page.spiralText)" :key="k"><wbr v-if="k">{{ part }}</template></p>
          </div>
          <figure class="cur-years-photo">
            <div class="cur-frame" data-wash="sky,.6,.58,.58,.56,.026,36"><ResponsivePicture v-bind="withPhotoStyle(pagePhotoAttrs('cur-years', page.yearsPhoto, '(max-width: 900px) 100vw, 45vw'), page.yearsPhoto)" :alt="pagePhotoAlt(YEARS_ALT, page.yearsPhoto, page.yearsPhotoAlt)" loading="lazy" /></div>
            <figcaption v-if="page.yearsCaption">{{ page.yearsCaption }}</figcaption>
          </figure>
        </div>
        <ol class="cur-year-list" data-reveal>
          <li v-for="(year, i) in years" :key="year.name" class="cur-year" :style="{ '--i': i, '--s': year.scale }">
            <span class="cur-year-age" aria-hidden="true"><span class="cur-blot" :data-blot="year.pigment" /><b>{{ year.age }}</b><sup>歲</sup></span>
            <p class="cur-year-name"><b>{{ year.name }}</b></p>
            <h3>「{{ year.motto }}」</h3>
            <p>{{ year.text }}</p>
            <small>當年 9 月 1 日（含）以前滿 {{ year.age }} 歲</small>
          </li>
        </ol>
      </div>
    </section>

    <!-- 02 課程方向：大小錯落，品德培養印在一片顏料上 -->
    <section id="directions" data-track-section="directions" class="cur-sec cur-directions" aria-labelledby="directions-title">
      <canvas class="cur-wash" aria-hidden="true" />
      <div class="cur-wrap">
        <div class="cur-dir-head" data-reveal>
          <p class="cur-kicker"><span class="cur-num" lang="en">02</span></p>
          <h2 id="directions-title" class="cur-title"><template v-for="(line, i) in pageTitleLines(page.directionsTitle)" :key="i"><br v-if="i">{{ line }}</template></h2>
          <p v-if="page.directionsText" class="cur-text"><template v-for="(part, k) in punctuationBreaks(page.directionsText)" :key="k"><wbr v-if="k">{{ part }}</template></p>
        </div>
        <ul class="cur-dir-grid" aria-label="七個課程方向" data-reveal-group>
          <li v-for="item in directions" :key="item.key" class="cur-dir" :class="`cur-dir--${item.key}`" data-reveal>
            <span v-if="!item.image" class="cur-blot" data-blot="orange" aria-hidden="true" />
            <div v-if="item.image" class="cur-frame" :data-wash="item.wash">
              <ResponsivePicture v-bind="pagePhotoAttrs(item.image, item.photo, item.sizes ?? DIRECTION_SIZES)" :alt="pagePhotoAlt(item.alt ?? '', item.photo, item.photoAlt)" :style="pagePhotoStyle(item.position, item.photo)" loading="lazy" />
            </div>
            <div class="cur-dir-copy">
              <h3>{{ item.title }}</h3>
              <p class="cur-dir-sub">{{ item.sub }}</p>
              <p v-if="item.text">{{ item.text }}</p>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <!-- 03 兒童美術館：作品保留原本比例，沙龍式掛成一面牆 -->
    <section id="gallery" data-track-section="gallery" class="cur-sec cur-gallery" aria-labelledby="gallery-title">
      <canvas class="cur-wash" aria-hidden="true" />
      <div class="cur-wrap">
        <div class="cur-split-head" data-reveal>
          <div>
            <p class="cur-kicker"><span class="cur-num" lang="en">03</span></p>
            <h2 id="gallery-title" class="cur-title"><template v-for="(line, i) in pageTitleLines(page.galleryTitle)" :key="i"><br v-if="i">{{ line }}</template></h2>
          </div>
          <p v-if="page.galleryText || page.gallerySource" class="cur-text"><template v-for="(part, k) in punctuationBreaks(page.galleryText)" :key="k"><wbr v-if="k">{{ part }}</template><small v-if="page.gallerySource" class="cur-source">{{ page.gallerySource }}</small></p>
        </div>
        <ul class="cur-art-wall" ref="galleryRail" aria-label="孩子的作品" :style="galleryTail" @scroll.passive="onGalleryScroll" data-reveal-group data-wash-mobile="sun,.45,.38,.72,.28,.022,34">
          <li v-for="art in gallery" :key="art.image" class="cur-art" data-reveal>
            <div class="cur-frame" :data-wash="art.wash"><ResponsivePicture v-bind="withPhotoStyle(pagePhotoAttrs(art.image, art.photo, art.tall ? GALLERY_SIZES_TALL : GALLERY_SIZES), art.photo)" :alt="pagePhotoAlt(art.alt, art.photo, art.photoAlt)" loading="lazy" /></div>
            <span>{{ art.label }}</span>
          </li>
        </ul>
        <ol class="cur-ticks" aria-label="跳到某一件作品">
          <li v-for="(art, i) in gallery" :key="art.image"><button type="button" :aria-label="`第 ${i + 1} 件：${art.label}`" :aria-current="galleryAt === i + 1 ? 'true' : undefined" @click="showArt(i)" /></li>
        </ol>
        <figure class="cur-band" data-reveal>
          <div class="cur-frame" :data-wash="FLOOR.wash"><ResponsivePicture v-bind="pagePhotoAttrs(FLOOR.image, undefined, BAND_SIZES)" :alt="FLOOR.alt" :style="{ objectPosition: FLOOR.position }" loading="lazy" /></div>
        </figure>
      </div>
    </section>

    <!-- 04 五件事：紙上的五幅畫，各配一種顏料 -->
    <section id="daily" data-track-section="daily" class="cur-sec cur-daily" aria-labelledby="daily-title">
      <canvas class="cur-wash" aria-hidden="true" />
      <div class="cur-wrap">
        <div class="cur-split-head" data-reveal>
          <div>
            <p class="cur-kicker"><span class="cur-num" lang="en">04</span></p>
            <h2 id="daily-title" class="cur-title"><template v-for="(line, i) in pageTitleLines(page.dailyTitle)" :key="i"><br v-if="i">{{ line }}</template></h2>
          </div>
          <p v-if="page.dailyText || page.dailySource" class="cur-text"><template v-for="(part, k) in punctuationBreaks(page.dailyText)" :key="k"><wbr v-if="k">{{ part }}</template><small v-if="page.dailySource" class="cur-source">{{ page.dailySource }}</small></p>
        </div>
        <ol class="cur-daily-list" aria-label="五件事" data-reveal-group>
          <li v-for="(item, i) in daily" :key="item.image" class="cur-thing" data-reveal>
            <div class="cur-frame" :data-wash="item.wash"><ResponsivePicture v-bind="withPhotoStyle(pagePhotoAttrs(item.image, item.photo, '(max-width: 760px) 148px, (max-width: 1100px) 50vw, 400px'), item.photo)" :alt="pagePhotoAlt(item.alt, item.photo, item.photoAlt)" loading="lazy" /></div>
            <p class="cur-thing-no" lang="en"><span class="cur-blot" :data-blot="item.pigment" aria-hidden="true" />{{ String(i + 1).padStart(2, '0') }}</p>
            <h3>{{ item.title }}</h3>
            <p>{{ item.text }}</p>
          </li>
        </ol>
        <figure class="cur-band" data-reveal>
          <div class="cur-frame" :data-wash="KITE.wash"><ResponsivePicture v-bind="pagePhotoAttrs(KITE.image, undefined, BAND_SIZES)" :alt="KITE.alt" :style="{ objectPosition: KITE.position }" loading="lazy" /></div>
        </figure>
      </div>
    </section>

    <!-- 結尾：教學理念（2026-09-28 取代原本的結尾卡片，使用者要求） -->
    <section id="belief" data-track-section="belief" class="cur-sec cur-belief" aria-labelledby="belief-title">
      <canvas class="cur-wash" aria-hidden="true" />
      <div class="cur-wrap cur-belief-body" data-reveal data-wash="sun,.5,.34,.42,.4,.016,44|mint,.14,.66,.18,.3,.02,34|sky,.86,.24,.16,.26,.02,34">
        <h2 id="belief-title" class="cur-belief-title"><template v-for="(line, i) in pageTitleLines(page.beliefTitle)" :key="i"><br v-if="i">{{ line }}</template></h2>
        <ul class="cur-belief-list">
          <li v-for="(belief, i) in page.beliefs" :key="i"><span class="cur-blot" :data-blot="BELIEF_PIGMENTS[i]" aria-hidden="true" />{{ belief }}</li>
        </ul>
        <p class="cur-belief-close">{{ page.beliefClose }}<small v-if="page.beliefSource" class="cur-source">{{ page.beliefSource }}</small></p>
      </div>
    </section>
  </main>
</template>

<style scoped src="../assets/css/curriculum.css"></style>
