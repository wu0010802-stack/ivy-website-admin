<script setup lang="ts">
import type { Campus } from '~/types/site-content'
import { ANNI_MEDIA } from '~/utils/anniversary/media'
import { ANNI_MILESTONES, ANNI_YEARS, anniversaryYearMeta, campusCountAt, milestoneOf } from '~/utils/anniversary/timeline'
import { countWord } from '~/utils/campus-count'
import { campusMapUrl } from '~/utils/site-links'
import { ANNI_ARTWORKS } from '~/utils/anniversary/gallery'
import { responsiveImage } from '~/utils/responsive-image'
import { FILM_TITLE } from '~/utils/anniversary/film'
import type { CrayonPad } from '~/utils/anniversary/crayonPad'

// 30 週年分頁：首屏放映區（紀念影片《長成自己喜歡的樣子》＋影片裡的話）→ 1997–2027 時間軸（旁邊的高雄地圖跟著長）
// → 線畫成 30、校徽印進 0 → 30 支蠟筆蠟燭 → 作品拼成的 30 → 換你畫一個 30。
// 2026-11-11：10-04 的 30 秒開場動畫《手牽手，走到 30》（一進頁面自動播、飛進首屏海報相框）拿掉，換成 2 分 24 秒的紀念影片；
// 新片有配樂、長度也不適合當擋在頁面前面的開場，改成首屏的放映區，按了才播（components/AnniversaryFilm.vue）。
// 伺服器端先輸出完整可讀的內容；蠟筆線、紙偶、立體卡片、地圖動畫、蠟燭、拼圖、畫板都在 onMounted 之後才載入。
const props = defineProps<{ campuses: Campus[] }>()

const campusOf = (key: string) => props.campuses.find((c) => c.key === key)
const rows = computed(() => ANNI_YEARS.map((year) => {
  const m = milestoneOf(year)
  return { year, milestone: m, campus: m ? campusOf(m.key) : undefined }
}))
const campusNames = computed(() => ANNI_MILESTONES.map((m) => campusOf(m.key)?.name.replace('校', '') ?? '').filter(Boolean))
// 專有名詞與「2027 年」不拆行（2026-10-13）：中文字之間都能換行，窄欄會拆成「常春／藤」「高／雄」「義／華路」「2027／年」。
// 只處理程式裡寫好的字（首屏導言；校名另外各包一段），字不變，只是包進不換行的 span。
const NOBR = /(常春藤|高雄|三民區|義華路|\d+ 年)/
const nobr = (text: string) => text.split(NOBR).filter(Boolean).map((t) => ({ t, keep: NOBR.test(t) }))
// 沿革每句都很短（逗號前後各不到 10 字）：整句不換行，窄欄只在逗號後換行，不會拆成「義／華路」「有／了」
// 切在每個逗號後面、逗號留在前一段。不用 lookbehind 的 split：Safari 16.4 以前沒有 lookbehind，整頁會在這一行丟 SyntaxError（2026-11-13）。
const clauses = (text: string) => text.match(/[^，]*，|[^，]+/g) ?? [text]
// 「現在有幾所」跟著啟用中的分校（2026-12-24）：後台停用一校後，數字要和後面列出的校名對得上。沿革那幾句是歷史，不跟著改。
const campusTotal = computed(() => countWord(campusNames.value.length))
const heroLead = computed(() => nobr(`1997 年，第一間常春藤在高雄三民區義華路成立，到 2027 年滿 30 年。現在高雄有${campusTotal.value}所常春藤：`))
// 門牌和「號」不拆開（2026-10-13；原本斷成「明華一路176／號」）。地址是後台內容，只把最後一段「數字＋號」包成不換行，字不變。
const addressParts = (a: string): [string, string] => { const m = /^(.*?)(\d+(?:[-之]\d+)?號.*)$/.exec(a); return m ? [m[1]!, m[2]!] : [a, ''] }
const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`
const photoOf = (c: Campus | undefined) => (c ? responsiveImage(c.image, '(max-width: 760px) 92vw, 520px') : undefined)
const artThumbs = ANNI_ARTWORKS.map((a) => ({ ...a, img: responsiveImage(a.image, '(max-width: 760px) 22vw, 120px') }))

// ── 計數器：時間軸告訴我們現在走到哪一年 ──
const year = ref(ANNI_YEARS[0]!)
const yearDigits = computed(() => String(year.value).split(''))
const yearMeta = computed(() => anniversaryYearMeta(year.value))
const campusCount = computed(() => campusCountAt(year.value))

// ── 卡片翻面看校舍照片 ──
const flipped = ref<Record<string, boolean>>({})
const toggleFlip = (key: string) => { flipped.value = { ...flipped.value, [key]: !flipped.value[key] } }

// ── 作品拼圖與燈箱 ──
const artActive = ref(-1)
const lightbox = ref<HTMLDialogElement | null>(null)
const lightboxIndex = ref(0)
// 點背景關閉（2026-10-12，比照首頁活動對話框）：對話框沒有內距，點到 dialog 本身就是點到背景。
const closeLightboxOnBackdrop = (e: MouseEvent) => { if (e.target === lightbox.value) lightbox.value?.close() }
const lightboxRatio = computed(() => { const r = responsiveImage(artThumbs[lightboxIndex.value]!.image); return r.width && r.height ? r.width / r.height : 1 })
const openArt = (i: number) => {
  lightboxIndex.value = i
  lightbox.value?.showModal()
}

// ── 畫板 ──
const PAD_COLORS = [
  { key: 'green', label: '深綠', css: 'var(--green)' },
  { key: 'leaf', label: '草綠', css: 'rgb(var(--ivy-paint-leaf-rgb))' },
  { key: 'sun', label: '暖黃', css: 'rgb(var(--ivy-paint-sun-rgb))' },
  { key: 'orange', label: '橘色', css: 'rgb(var(--ivy-paint-orange-rgb))' },
  { key: 'sky', label: '天藍', css: 'rgb(var(--ivy-paint-sky-rgb))' },
  { key: 'mint', label: '薄荷', css: 'rgb(var(--ivy-paint-mint-rgb))' }
] as const
const padColor = ref<string>(PAD_COLORS[0].key)
const padGuide = ref(true)
const padReady = ref(false)
const padSaved = ref('')
const padStrokes = ref(0)
const padReplaying = ref(false)
const padShare = ref<File | null>(null)
/** 畫板不能用時才寫的一句話（2026-12-24；原本只是整排按鈕變灰） */
const padNote = ref('')
const PAD_LOST = '畫紙暫時不能用，請重新整理頁面再試一次。'

// ── 首屏：分享影片、這一頁的內容 ──
// 手機用系統的分享面板（可以直接傳到 LINE）；沒有分享面板就把連結複製起來。連結帶 #film，打開就停在影片。
const shareNote = ref('')
let shareTimer = 0
const shareFilm = async () => {
  const data = { title: `常春藤 30 週年紀念影片《${FILM_TITLE}》`, url: `${location.origin}/anniversary#film` }
  if (typeof navigator.share === 'function' && navigator.canShare?.(data) !== false) {
    try { await navigator.share(data) } catch { /* 使用者取消分享 */ }
    return
  }
  try { await navigator.clipboard.writeText(data.url); shareNote.value = '連結已複製' } catch { shareNote.value = data.url }
  clearTimeout(shareTimer)
  shareTimer = window.setTimeout(() => { shareNote.value = '' }, 4000)
}
// 首屏下方的索引（同關於、特色教學、環境、入學頁都有的那一排）：這一頁很長，蠟燭、作品、畫板一點就到
const INDEX = [
  { href: '#anni-line', name: '三十年', note: '1997 到 2027', color: 'var(--anni-crayon)' },
  { href: '#anni-cake', name: '吹蠟燭', note: '30 支蠟筆蠟燭', color: 'rgb(var(--ivy-paint-sun-rgb))' },
  { href: '#anni-art', name: '孩子的作品', note: `${ANNI_ARTWORKS.length} 件作品`, color: 'rgb(var(--ivy-paint-orange-rgb))' },
  { href: '#anni-draw', name: '換你畫', note: '畫一個 30', color: 'rgb(var(--ivy-paint-sky-rgb))' }
]

// ── 元素 ──
const root = ref<HTMLElement | null>(null)
const track = ref<HTMLElement | null>(null)
const mapCard = ref<{ setYear: (y: number) => void } | null>(null)
const mosaicCanvas = ref<HTMLCanvasElement | null>(null)
const padCanvas = ref<HTMLCanvasElement | null>(null)

let cleanups: Array<() => void> = []
let pad: CrayonPad | null = null
let disposed = false
let motion: MediaQueryList | null = null

const selectColor = (key: string) => {
  padColor.value = key
  const c = PAD_COLORS.find((p) => p.key === key)
  if (c && pad) pad.setColor(c.css)
}
const toggleGuide = () => { padGuide.value = !padGuide.value; pad?.setGuide(padGuide.value) }
const clearPad = () => { pad?.clear(); padSaved.value = ''; padShare.value = null }
const undoPad = () => { if (pad?.undo()) { padSaved.value = ''; padShare.value = null } }
const replayPad = async () => {
  if (!pad || padReplaying.value) return
  padReplaying.value = true
  await pad.replay()
  padReplaying.value = false
}
const PAD_FILE = '常春藤30週年-我畫的30.png'
const savePad = async () => {
  if (!pad) return
  padSaved.value = ''
  padShare.value = null
  padSaved.value = await pad.save()
  // 手機上可以直接分享到 LINE 之類的 App（系統分享面板）；不支援就只給下載連結
  const blob = await pad.saveBlob()
  if (blob && typeof File !== 'undefined') {
    const file = new File([blob], PAD_FILE, { type: 'image/png' })
    if (navigator.canShare?.({ files: [file] })) padShare.value = file
  }
}
const sharePad = async () => {
  if (!padShare.value) return
  try { await navigator.share({ files: [padShare.value], title: '常春藤 30 週年', text: '我畫的 30' }) } catch { /* 使用者取消分享 */ }
}
const onPadKey = (e: KeyboardEvent) => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undoPad() }
}

// ── 時間軸 ──
let trackRun = 0
let trackOff: (() => void) | null = null
/** 掛上時間軸；中途切換「減少動態」時整條重掛（動與不動是兩套寫法，2026-12-24） */
async function startTrack() {
  const run = ++trackRun
  trackOff?.()
  trackOff = null
  try {
    const { mountTrack } = await import('~/utils/anniversary/track')
    if (disposed || run !== trackRun) return
    // 上一次若退回靜態（showStaticTrack），重掛前先復原
    root.value?.classList.add('is-live')
    root.value?.querySelector<HTMLElement>('.anni-finale')?.style.removeProperty('height')
    const off = await mountTrack(track.value!, { reduce: motion!.matches, onYear: (y) => { year.value = y }, onProgress: (y) => mapCard.value?.setYear(y) })
    if (disposed || run !== trackRun) off(); else trackOff = off
  } catch (e) {
    if (disposed || run !== trackRun) return
    console.error(e)
    showStaticTrack()
  }
}
/** 時間軸載不到時回到沒有動畫的樣子：靜態的線與水彩畫、卡片立著、年份與地圖停在最後一年（原本卡片全部倒平、年份停在 1997） */
function showStaticTrack() {
  root.value?.classList.remove('is-live')
  root.value?.querySelectorAll<HTMLElement>('.anni-card').forEach((card) => { card.dataset.state = 'up' })
  const finale = root.value?.querySelector<HTMLElement>('.anni-finale')
  finale?.classList.remove('is-live', 'is-pinned', 'is-still')
  // 為釘住的舞台預留的捲動距離也收掉，不留一大段空白
  if (finale) finale.style.height = 'auto'
  year.value = ANNI_YEARS[ANNI_YEARS.length - 1]!
  mapCard.value?.setYear(year.value)
}
const onMotion = () => { if (trackRun) void startTrack() }

onMounted(async () => {
  if (!root.value) return
  root.value.classList.add('is-live')
  motion = matchMedia('(prefers-reduced-motion: reduce)')
  motion.addEventListener('change', onMotion)
  // 時間軸：進到視窗附近才載入（紙偶、蠟筆線、立體卡片、校徽）
  const lazy = (el: HTMLElement | null | (HTMLElement | null)[], load: () => Promise<() => void>) => {
    const els = (Array.isArray(el) ? el : [el]).filter((e): e is HTMLElement => Boolean(e))
    if (!els.length) return
    const io = new IntersectionObserver(async (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      io.disconnect()
      try {
        const off = await load()
        // 還在載入就離開這一頁：卸載時的清理已經跑過，晚到的要自己收掉（2026-12-24；原本監聽與 WebGL 會一直留著）
        if (disposed) off(); else cleanups.push(off)
      } catch (e) { if (!disposed) console.error(e) }
    }, { rootMargin: '600px 0px' })
    els.forEach((e) => io.observe(e))
    cleanups.push(() => io.disconnect())
  }
  // 結尾舞台也算：直接落在結尾以下（#anni-cake、返回）時時間軸不在範圍內，舞台照樣要掛上（2026-10-12）。
  lazy([track.value, root.value.querySelector<HTMLElement>('.anni-finale')], async () => {
    await startTrack()
    return () => { trackOff?.(); trackOff = null }
  })
  lazy(mosaicCanvas.value, async () => {
    const { mountMosaic } = await import('~/utils/anniversary/mosaic')
    if (disposed) return () => {}
    return mountMosaic(mosaicCanvas.value!, { get reduce() { return motion!.matches }, onHover: (i) => { artActive.value = i }, onPick: openArt, active: () => artActive.value })
  })
  lazy(padCanvas.value, async () => {
    const { mountCrayonPad } = await import('~/utils/anniversary/crayonPad')
    if (disposed) return () => {}
    const p = await mountCrayonPad(padCanvas.value!, {
      color: PAD_COLORS[0].css, colors: PAD_COLORS.map((c) => c.css), guide: padGuide.value,
      // 又畫了一筆（或復原、擦掉）：先前存好的圖已經不是現在這張，下載與分享一起收起來（2026-12-24）
      onStrokes: (n) => { padStrokes.value = n; padSaved.value = ''; padShare.value = null },
      onLost: (lost) => { padReady.value = !lost; padNote.value = lost ? PAD_LOST : '' }
    }).catch((e) => { padNote.value = PAD_LOST; throw e })
    if (!p) { padNote.value = '這個瀏覽器不能用畫板。'; return () => {} }
    pad = p
    padReady.value = true
    return () => { p.destroy(); pad = null }
  })
})
onBeforeUnmount(() => { disposed = true; motion?.removeEventListener('change', onMotion); trackOff?.(); trackOff = null; cleanups.forEach((fn) => fn()); cleanups = []; clearTimeout(shareTimer) })
</script>

<template>
  <main id="main" ref="root" tabindex="-1" class="anni" data-cta-entry="anniversary" :style="{ '--anni-paper-tile': `url(${ANNI_MEDIA.paper})` }">
    <!-- 首屏：標題、紀念影片（放映區）、這一頁的內容。手機的順序是標題 → 影片 → 介紹 → 索引 -->
    <section class="anni-hero" data-track-section="hero" aria-labelledby="anni-title">
      <div class="container anni-hero-in">
        <div class="anni-hero-title">
          <h1 id="anni-title">常春藤 30 週年</h1>
          <p class="anni-hero-years"><span>1997</span><span class="anni-hero-dash" aria-hidden="true" /><span>2027</span></p>
        </div>
        <div class="anni-hero-copy">
          <p class="anni-hero-lead">
            <template v-for="(part, i) in heroLead" :key="i"><span v-if="part.keep" class="anni-nobr">{{ part.t }}</span><template v-else>{{ part.t }}</template></template><template v-for="(n, i) in campusNames" :key="n">{{ i ? '、' : '' }}<span class="anni-nobr">{{ n }}</span></template>。
          </p>
          <div class="anni-hero-actions">
            <button type="button" class="button outline" @click="shareFilm">
              <svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow-up-right" /></svg>分享影片
            </button>
            <NuxtLink class="button outline" to="/visit">預約參觀</NuxtLink>
            <p class="anni-hero-note" aria-live="polite">{{ shareNote }}</p>
          </div>
        </div>
        <AnniversaryFilm />
        <nav class="anni-index" aria-label="這一頁的內容">
          <a v-for="item in INDEX" :key="item.href" :href="item.href" :style="{ '--dot': item.color }">
            <span class="anni-index-dot" aria-hidden="true" />
            <span><b>{{ item.name }}</b><small>{{ item.note }}</small></span>
          </a>
        </nav>
      </div>
    </section>

    <!-- 時間軸：往下捲，蠟筆線跟著畫，五校在成立那一年立起來，旁邊的地圖跟著長 -->
    <section id="anni-line" class="anni-line" data-track-section="timeline" aria-labelledby="anni-line-title">
      <div class="container anni-line-head">
        <h2 id="anni-line-title">1997 到 2027</h2>
      </div>
      <!-- 地圖的靜態線條（約 18KB 路徑）掛上之後才輸出：地圖都在首屏以下，HTML 不必帶著它 -->
      <ClientOnly><AnniversaryMapSprite /></ClientOnly>
      <div class="container anni-overview">
        <AnniversaryMap :campuses="campuses" variant="overview" />
      </div>
      <div ref="track" class="container anni-track">
        <div class="anni-rail" aria-hidden="true">
          <canvas class="anni-ink" />
          <canvas class="anni-kids" />
        </div>
        <div class="anni-mapcard" role="group" aria-label="時間軸走到的年份與高雄地圖">
          <div class="anni-counter" aria-hidden="true">
            <div class="anni-flap">
              <span v-for="(d, i) in yearDigits" :key="`${i}-${d}`" class="anni-flap-digit">{{ d }}</span>
            </div>
            <p class="anni-counter-meta"><span>{{ yearMeta.prefix }} <b>{{ yearMeta.n }}</b> 年</span><span><b>{{ campusCount }}</b> 所校園</span></p>
          </div>
          <AnniversaryMap ref="mapCard" :campuses="campuses" variant="card" />
        </div>
        <ol class="anni-years">
          <li v-for="row in rows" :key="row.year" :class="{ 'is-campus': row.milestone }" :data-year="row.year">
            <span class="anni-year">{{ row.year }}</span>
            <article v-if="row.milestone && row.campus" :id="`anni-campus-${row.milestone.key}`" class="anni-campus" :data-campus="row.milestone.key">
              <div class="anni-campus-in">
                <div class="anni-card" data-state="flat" :class="{ 'is-flipped': flipped[row.milestone.key] }">
                  <div class="anni-card-turn">
                    <div class="anni-card-face">
                      <img
                        class="anni-card-still"
                        :src="`/assets/campus-line-art-${row.milestone.key}-colour.webp`"
                        width="768"
                        height="512"
                        alt=""
                        loading="lazy"
                      >
                      <canvas class="anni-card-canvas" />
                    </div>
                    <div class="anni-card-back">
                      <ResponsivePicture
                        :src="photoOf(row.campus)!.src"
                        :srcset="photoOf(row.campus)!.srcset"
                        :sizes="photoOf(row.campus)!.sizes"
                        :avifSrcset="photoOf(row.campus)!.avifSrcset"
                        :alt="`${row.campus.name}校舍外觀`"
                        loading="lazy"
                      />
                    </div>
                  </div>
                  <span class="anni-card-shadow" aria-hidden="true" />
                </div>
                <div class="anni-campus-text">
                  <p class="anni-campus-year">{{ row.year }}<span>民國 {{ row.milestone.roc }} 年</span></p>
                  <h3>{{ row.campus.name }}</h3>
                  <p class="anni-campus-history">
                    <span v-for="(c, i) in clauses(row.milestone.history)" :key="i" class="anni-nobr">{{ c }}</span>
                  </p>
                  <dl class="anni-campus-info">
                    <dt>地址</dt>
                    <dd>
                      {{ addressParts(row.campus.address)[0] }}<span class="anni-nobr">{{ addressParts(row.campus.address)[1] }}</span> <a class="anni-maplink" :href="campusMapUrl(row.campus)" target="_blank" rel="noopener noreferrer">地圖 ↗<span class="sr-only">（{{ row.campus.name }}，另開新視窗）</span></a>
                    </dd>
                    <dt>電話</dt><dd><a :data-campus-key="row.campus.key" :href="telHref(row.campus.phone)">{{ row.campus.phone }}</a></dd>
                  </dl>
                  <div class="anni-campus-actions">
                    <button type="button" class="text-link" @click="toggleFlip(row.milestone.key)">
                      {{ flipped[row.milestone.key] ? '看水彩畫' : '看校舍照片' }}
                    </button>
                    <BookingCta :campus-key="row.milestone.key" button-class="button primary anni-book" />
                  </div>
                </div>
              </div>
            </article>
          </li>
        </ol>
      </div>
      <!-- 結尾：線接進來畫出 30，孩子跳進 0 的中間，校徽印上去 -->
      <div class="anni-finale" role="group" aria-label="2027 年，滿 30 年">
        <div class="anni-finale-stage">
          <div class="container anni-finale-box">
            <canvas class="anni-finale-ink" aria-hidden="true" />
            <div class="anni-crest-art">
              <img src="/assets/ivy-30th-anniversary-projection.webp" width="1254" height="1254" alt="常春藤 30 週年校徽：皇冠、星星、月桂、手牽手的兩個孩子與 30th Anniversary 緞帶" loading="lazy">
              <canvas class="anni-crest-canvas" aria-hidden="true" />
            </div>
            <canvas class="anni-finale-kids" aria-hidden="true" />
            <p class="anni-crest-caption"><b>2027 年，滿 30 年。</b><span><span class="anni-nobr">從義華的第一間，</span><span class="anni-nobr">到現在高雄的{{ campusTotal }}所校園。</span></span></p>
          </div>
        </div>
      </div>
    </section>

    <!-- 幫常春藤吹蠟燭：30 支蠟筆蠟燭 -->
    <AnniversaryCake :colors="PAD_COLORS.map((c) => c.css)" />

    <!-- 作品拼成的 30 -->
    <section id="anni-art" class="anni-art" data-track-section="art" aria-labelledby="anni-art-title">
      <div class="container anni-art-grid">
        <div class="anni-art-copy">
          <h2 id="anni-art-title">孩子的作品拼成的 30</h2>
          <ul class="anni-art-list">
            <li v-for="(a, i) in artThumbs" :key="a.image">
              <button
                type="button"
                :class="{ 'is-active': artActive === i }"
                :aria-label="`看作品：${a.label}，${a.alt}`"
                @pointerenter="artActive = i"
                @pointerleave="artActive = -1"
                @focus="artActive = i"
                @blur="artActive = -1"
                @click="openArt(i)"
              >
                <ResponsivePicture :src="a.img.src" :srcset="a.img.srcset" :sizes="a.img.sizes" :avifSrcset="a.img.avifSrcset" alt="" loading="lazy" />
                <span>{{ a.label }}</span>
              </button>
            </li>
          </ul>
        </div>
        <div class="anni-mosaic">
          <canvas ref="mosaicCanvas" aria-hidden="true" />
        </div>
      </div>
      <dialog ref="lightbox" class="anni-lightbox" :aria-label="artThumbs[lightboxIndex]?.label" @click="closeLightboxOnBackdrop">
        <form method="dialog">
          <ResponsivePicture
            :src="responsiveImage(artThumbs[lightboxIndex]!.image).src"
            :srcset="responsiveImage(artThumbs[lightboxIndex]!.image).srcset"
            :avifSrcset="responsiveImage(artThumbs[lightboxIndex]!.image).avifSrcset"
            sizes="(max-width: 760px) 92vw, 70vh"
            :width="responsiveImage(artThumbs[lightboxIndex]!.image).width"
            :height="responsiveImage(artThumbs[lightboxIndex]!.image).height"
            :style="{ '--anni-ar': lightboxRatio }"
            :alt="artThumbs[lightboxIndex]!.alt"
            loading="lazy"
          />
          <p><b>{{ artThumbs[lightboxIndex]!.label }}</b>{{ artThumbs[lightboxIndex]!.alt }}</p>
          <button class="button outline" type="submit">關閉</button>
        </form>
      </dialog>
    </section>

    <!-- 換你畫一個 30 -->
    <section id="anni-draw" class="anni-draw" data-track-section="draw" aria-labelledby="anni-draw-title" @keydown="onPadKey">
      <div class="container anni-draw-grid">
        <div class="anni-draw-copy">
          <h2 id="anni-draw-title">換你畫一個 30</h2>
          <div class="anni-crayons" role="radiogroup" aria-label="蠟筆顏色">
            <!-- 原生單選（2026-12-24）：方向鍵換色、整組一個 Tab 停點由瀏覽器負責 -->
            <label v-for="c in PAD_COLORS" :key="c.key" class="anni-crayon" :class="{ 'is-picked': padColor === c.key }" :style="{ '--crayon': c.css }">
              <input type="radio" name="anni-crayon" autocomplete="off" :value="c.key" :checked="padColor === c.key" :aria-label="c.label" :disabled="!padReady" @change="selectColor(c.key)">
              <span class="anni-crayon-tip" aria-hidden="true" /><span class="anni-crayon-body" aria-hidden="true" />
            </label>
          </div>
          <div class="anni-draw-tools">
            <button type="button" class="button outline" :disabled="!padReady || !padStrokes || padReplaying" aria-keyshortcuts="Control+Z Meta+Z" @click="undoPad">
              <svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow-u-up-left" /></svg>復原
            </button>
            <button type="button" class="button outline" :disabled="!padReady || !padStrokes || padReplaying" @click="replayPad">
              <svg class="icon" aria-hidden="true" focusable="false"><use href="#i-play" /></svg>{{ padReplaying ? '重播中' : '重播' }}
            </button>
            <button type="button" class="button outline" :aria-pressed="padGuide" :disabled="!padReady" @click="toggleGuide">照虛線描</button>
            <button type="button" class="button outline" :disabled="!padReady || padReplaying" @click="clearPad">擦掉重畫</button>
          </div>
          <div class="anni-draw-tools">
            <button type="button" class="button primary" :disabled="!padReady || padReplaying" @click="savePad">存成圖片</button>
            <AnniversarySoundToggle />
          </div>
          <p class="anni-draw-note" aria-live="polite">
            <template v-if="padNote">{{ padNote }}</template>
            <template v-else-if="padSaved">
              <a :href="padSaved" :download="PAD_FILE">圖片好了，點這裡下載</a>
              <button v-if="padShare" type="button" class="anni-draw-share" @click="sharePad">分享給家人</button>
            </template>
          </p>
        </div>
        <div class="anni-pad">
          <canvas ref="padCanvas" class="anni-pad-canvas" role="img" aria-label="畫紙：用滑鼠或手指拖曳就能畫" />
        </div>
      </div>
    </section>

    <section class="anni-visit" data-track-section="visit" aria-labelledby="anni-visit-title">
      <div class="container anni-visit-inner">
        <h2 id="anni-visit-title">帶孩子來學校看看</h2>
        <p><span class="anni-nobr">想看看孩子每天在哪裡上學，</span><span class="anni-nobr">可以預約到校參觀。</span></p>
        <NuxtLink class="button yellow" to="/visit">預約參觀</NuxtLink>
      </div>
    </section>
  </main>
</template>

<style scoped src="../assets/css/anniversary.css"></style>
