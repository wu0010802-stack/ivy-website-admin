<script setup lang="ts">
import type { NuxtError } from '#app'
import { FALLBACK_CAMPUSES } from '~/utils/fallback-campuses'
import { countWord } from '~/utils/campus-count'
import { punctuationBreaks } from '~/utils/phrase'
import { telHref } from '~/utils/tel-href'

// 全站錯誤頁（2026-09-29 評析：原本掉進 Nuxt 預設的英文 404，沒有品牌也沒有路可走）。
// 列出五校電話與入口；內容服務本身掛掉（503 等）讀不到發布內容時，用隨程式發布的校名與電話（2026-12-22），不連到同樣打不開的預約頁。
// 2026-10-03 404 加立體書校徽（CrestPopup，「這一頁不在書裡」）；503 不放，那時不該讓人覺得在玩。
const props = defineProps<{ error: NuxtError }>()

const notFound = computed(() => props.error.statusCode === 404)
const { data } = usePublishedSite()
const content = computed(() => data.value?.content)
const campuses = computed(() => content.value?.campuses?.length ? content.value.campuses : FALLBACK_CAMPUSES)

const lead = computed(() => notFound.value
  ? '網址可能打錯了，或這一頁已經搬家。'
  : '我們正在處理，請稍後重新整理。急著聯絡的話，可以直接打電話給校區。')

// 標題結尾跟著全站（seo.ts 的 TITLE_BRAND）：2026-11-11 全站改成「常春藤幼兒園」時這裡寫死品牌名、漏改。
useHead({
  title: computed(() => `${notFound.value ? '找不到這一頁' : '網站暫時無法顯示'}｜${TITLE_BRAND}`),
  meta: [{ name: 'robots', content: 'noindex' }]
})

const goHome = () => clearError({ redirect: '/' })
const reload = () => { window.location.reload() }
</script>

<template>
  <div>
    <IconSprite />
    <a class="skip" href="#main">跳至主要內容</a>
    <NuxtRouteAnnouncer />
    <SiteHeader v-if="content" :content="content" />
    <main id="main" class="error-page" tabindex="-1">
      <div class="error-inner">
        <CrestPopup v-if="notFound" class="error-crest" />
        <p class="error-code">{{ error.statusCode }}</p>
        <h1>{{ notFound ? '找不到這一頁' : '網站暫時無法顯示' }}</h1>
        <p class="error-lead"><template v-for="(part, k) in punctuationBreaks(lead)" :key="k"><wbr v-if="k">{{ part }}</template></p>
        <div class="error-actions">
          <button class="button primary" type="button" @click="goHome">回到首頁</button>
          <NuxtLink v-if="notFound" class="error-text-link" to="/visit">預約參觀<svg class="icon" aria-hidden="true"><use href="#i-arrow-right" /></svg></NuxtLink>
          <button v-else class="error-text-link" type="button" @click="reload">重新整理</button>
        </div>
        <section class="error-campuses" aria-labelledby="error-campuses-title">
          <h2 id="error-campuses-title">{{ countWord(campuses.length) }}所校園</h2>
          <ul>
            <li v-for="campus in campuses" :key="campus.key">
              <!-- 原本是 span 卻畫成連結的樣子、點不動（2026-10-12）；分校頁 10-03 拿掉了，連到該校的預約頁。 -->
              <NuxtLink v-if="content" class="error-campus-name" :to="`/visit/${campus.key}`">{{ campus.name }}</NuxtLink>
              <span v-else class="error-campus-name is-plain">{{ campus.name }}</span>
              <span class="error-campus-district">{{ campus.district }}</span>
              <a v-if="campus.phone" class="error-campus-phone" :href="telHref(campus.phone)"><svg class="icon" aria-hidden="true"><use href="#i-phone" /></svg>{{ campus.phone }}</a>
            </li>
          </ul>
        </section>
      </div>
    </main>
    <SiteFooter v-if="content" :content="content" />
  </div>
</template>

<style scoped>
.error-page {padding:clamp(56px,10vw,120px) 0 clamp(64px,10vw,128px);background:var(--paper);color:var(--text)}
.error-page:focus {outline:none}
.error-inner {position:relative;width:min(720px,calc(100% - 40px));margin-inline:auto}
/* 立體書：窄螢幕在 404 字樣上方；夠寬時放到文字欄右側外面，不動原本的 720px 文字欄 */
.error-crest {--size:132px;margin:0 0 16px -8px}
@media(min-width:760px) {.error-crest {--size:168px}}
@media(min-width:1180px) {.error-crest {--size:176px;position:absolute;top:-8px;left:calc(100% + 32px);margin:0}}
@media(min-width:1320px) {.error-crest {--size:220px;left:calc(100% + 48px);top:-16px}}
/* 橫拿手機（2026-10-12）：原本第一屏只有頁首、168px 校徽和「404」，標題與按鈕都在折線下。 */
@media(max-width:1179px) and (max-height:500px) and (orientation:landscape) {.error-page {padding-top:24px}.error-crest {--size:96px;margin-bottom:8px}}
.error-code {margin:0 0 12px;color:var(--muted);font-size:var(--fs-sm);letter-spacing:.12em}
h1 {margin:0;color:var(--green);font:700 clamp(2rem,1.5rem + 2vw,2.75rem)/1.35 var(--font-head);letter-spacing:.02em}
/* 2026-10-13：說明在手機從詞中間斷（「可以從下／面的校區找起」）。keep-all 讓中文只在標點後換行，
   一段比一行長時 overflow-wrap:anywhere 才在字中間斷；pretty 避免一兩字的末行。
   Safari 的 keep-all 不在標點後換行，樣板在標點後另放 <wbr>（2026-12-24）。 */
.error-lead {max-width:34em;margin:20px 0 0;font-size:var(--fs-md);line-height:1.9;color:var(--muted);text-wrap:pretty;word-break:keep-all;overflow-wrap:anywhere}
.error-actions {display:flex;flex-wrap:wrap;align-items:center;gap:12px 28px;margin-top:32px}
/* 「回到首頁」用全站其他主要行動的膠囊（預約鈕、消息頁預約參觀），不是舊 .button 的 2px 方角（2026-10-13）。 */
.error-actions .button {border-radius:999px}
.error-text-link {display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0;border:0;background:none;color:var(--green);font:inherit;font-size:var(--fs-md);text-decoration:underline;text-underline-offset:6px;cursor:pointer}
.error-campuses {margin-top:clamp(48px,7vw,72px);padding-top:28px;border-top:1px solid var(--line)}
.error-campuses h2 {margin:0 0 8px;font:700 var(--fs-lg)/1.5 var(--font-head);color:var(--green)}
.error-campuses ul {margin:0;padding:0;list-style:none}
.error-campuses li {display:grid;grid-template-columns:minmax(6em,auto) 1fr auto;align-items:center;gap:4px 20px;padding:10px 0;border-bottom:1px solid var(--line)}
/* justify-self:start：格線第一欄至少 6em，連結原本被撐滿整欄，鍵盤焦點框是校名約兩倍寬的直角方塊（2026-10-13）。 */
.error-campus-name {display:inline-flex;align-items:center;justify-self:start;min-height:44px;border-radius:4px;color:var(--green);font-weight:700;text-decoration:underline;text-underline-offset:5px}
.error-campus-name.is-plain {text-decoration:none}
.error-campus-district {color:var(--muted);font-size:var(--fs-sm)}
.error-campus-phone {display:inline-flex;align-items:center;gap:8px;min-height:44px;color:var(--text);font-variant-numeric:tabular-nums}
.error-campus-phone .icon {width:16px;height:16px;color:var(--green)}
@media(max-width:520px) {
  .error-campuses li {grid-template-columns:1fr auto;row-gap:0}
  .error-campus-district {grid-row:2;grid-column:1}
  .error-campus-phone {grid-row:1 / span 2;grid-column:2}
}
</style>
