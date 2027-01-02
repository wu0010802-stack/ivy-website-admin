<script setup lang="ts">
import type { SiteContent } from '~/types/site-content'
import { siteLink } from '~/utils/site-links'
import { footerPrivacyEntry } from '~/utils/privacy-policy'
import { telHref } from '~/utils/tel-href'
import { isPlainLeftClick } from '~/utils/campusPhotoMorph'
import { copyrightThisYear } from '~/utils/copyright'
import { taipeiIsoDate } from '~/utils/taipei-date'

const props = defineProps<{ content: SiteContent }>()
const campuses = computed(() => props.content.campuses)
// 後台可編輯的頁尾連結；外部連結（https）另開分頁並標 ↗。
const links = computed(() => props.content.footer.links.flatMap((item) => {
  const link = siteLink(item.href)
  return link ? [{ ...item, ...link }] : []
}))
// 園方發布了隱私說明才顯示入口（規格 L130）。
const privacyNotice = computed(() => props.content.booking.privacyNotice ?? null)
// 政策已發布：頁尾放固定的「隱私權政策」連結，取代個資使用說明的對話框按鈕（避免兩個隱私入口）。
const privacyEntry = computed(() => footerPrivacyEntry(Boolean(props.content.privacyPolicy), Boolean(privacyNotice.value)))
const copyright = computed(() => copyrightThisYear(props.content.footer.copyright ?? '', Number.parseInt(taipeiIsoDate(), 10)))

// 連到目前這一頁的 NuxtLink 不會導覽也不會捲動：改成瞬間回到頂端（同頁首膠囊校徽，不用 smooth）。
// 鍵盤觸發（detail 為 0）時焦點一起移到內容開頭，不留在頁尾。
const route = useRoute()
function onSamePageClick(event: MouseEvent, path: string) {
  if (route.path !== path || !isPlainLeftClick(event)) return
  event.preventDefault()
  window.scrollTo({ top: 0, behavior: 'auto' })
  if (event.detail === 0) document.getElementById('main')?.focus({ preventScroll: true })
}
</script>

<template>
  <footer class="footer" data-cta-entry="footer">
    <div class="container footer-main">
      <div class="footer-brand">
        <NuxtLink to="/" class="footer-name" @click="onSamePageClick($event, '/')">
          {{ content.footer.brandName }}<span lang="en">{{ content.footer.brandNameEn }}</span>
        </NuxtLink>
        <p>{{ content.footer.tagline }}</p>
      </div>
      <div class="footer-links">
        <a
          v-for="link in links"
          :key="link.href"
          :href="link.href"
          :target="link.external ? '_blank' : undefined"
          :rel="link.external ? 'noopener noreferrer' : undefined"
        >{{ link.label }}<template v-if="link.external"> ↗<span class="sr-only">（另開新視窗）</span></template></a>
      </div>
      <div>
        <p class="footer-label">{{ content.footer.campusListLabel }}</p>
        <!-- 2026-09-27：每校補區域與參觀專線，家長最常找的聯絡方式在頁尾就拿得到。 -->
        <ul class="footer-campuses" id="footer-campuses">
          <li v-for="c in campuses" :key="c.key" :data-campus-key="c.key">
            <span class="footer-campus-name">{{ c.name }}</span>
            <span class="footer-campus-area">{{ c.district }}</span>
            <a v-if="c.phone" class="footer-campus-phone" :href="telHref(c.phone)" :aria-label="`撥打${c.name}電話 ${c.phone}`">{{ c.phone }}</a>
          </li>
        </ul>
      </div>
    </div>
    <div v-if="content.footer.copyright || content.footer.bottomNote || privacyEntry !== 'none'" class="container footer-bottom">
      <span v-if="copyright">{{ copyright }}</span>
      <NuxtLink v-if="privacyEntry === 'policy-link'" to="/privacy" class="footer-privacy-link" @click="onSamePageClick($event, '/privacy')">隱私權政策</NuxtLink>
      <PrivacyNoticeDialog v-else-if="privacyEntry === 'notice-dialog' && privacyNotice" :notice="privacyNotice" trigger-class="footer-privacy" />
      <span v-if="content.footer.bottomNote">{{ content.footer.bottomNote }}</span>
    </div>
  </footer>
</template>

<style scoped>
/* 2026-11-04：頁尾改深綠底＋全白字＋頂端 2px 黃銅線、字級各升一階（取代 10-20 的淡綠底＋深綠字），層次仍只靠字級與字重；2026-11-05 底色改 #21543F。色票在 tokens.css 的 --ivy-footer-*，字級在 styles.css 的 .footer-*。 */
.footer {
  --footer-bg: var(--ivy-footer-bg);
  --footer-text: var(--ivy-footer-text);
  --footer-line: var(--ivy-footer-line);
  --footer-edge: var(--ivy-footer-edge);
  --footer-focus: var(--footer-text);
  background: var(--footer-bg);
  color: var(--footer-text);
  border-top: 2px solid var(--footer-edge);
}
.footer-main p,
.footer-main .footer-label,
.footer-bottom { color: var(--footer-text); }
.footer-bottom { border-color: var(--footer-line); }
/* 版權與底部備註是後台文字：放一串網址時，手機會把整頁撐出橫向捲動（2026-12-24，摘自 PR #77）。 */
.footer-bottom > span { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
.footer a:hover { text-decoration: underline; text-underline-offset: 5px; }
.footer-privacy-link { text-decoration: underline; text-underline-offset: 5px; }
.footer a.footer-privacy-link:focus-visible { outline-color: var(--footer-focus); }
.footer a:focus-visible,
.footer :deep(.footer-privacy:focus-visible) { outline-color: var(--footer-focus); }

/* 五校一校一列：校名｜區域｜電話三欄對齊（subgrid 讓各列欄寬一致）。 */
.footer-campuses {
  display: grid;
  grid-template-columns: auto auto 1fr;
  column-gap: 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.footer-campuses li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; }
.footer-campus-area { font-size: var(--fs-sm); letter-spacing: .04em; }
.footer-campuses .footer-campus-phone { justify-self: start; font-family: var(--font-date); font-variant-numeric: tabular-nums; white-space: nowrap; }

@media (max-width: 1000px) {
  .footer-main { grid-template-columns: 1fr 1fr; }
  .footer-brand { grid-column: 1 / -1; }
}

@media (max-width: 760px) {
  .footer-links { grid-column: 1 / -1; }
  /* 手機改 flex 換行（2026-09-29）：字放大到一列放不下時，電話自己換到下一行，不會溢出深綠底。
     五校校名、區域都是三個字，一般字級下看起來仍是三欄對齊。 */
  .footer-campuses li { display: flex; flex-wrap: wrap; align-items: center; column-gap: 16px; }
}

@media (forced-colors: active) {
  .footer {
    --footer-bg: Canvas;
    --footer-text: CanvasText;
    --footer-line: CanvasText;
    --footer-edge: CanvasText;
    --footer-focus: Highlight;
  }
}
/* 舊版 Safari（iOS 15）的後備，2026-11-13：只在不支援的瀏覽器成立，其他瀏覽器畫面不變。說明見 styles.css 檔尾、tests/legacy-safari-20261113.spec.ts。
   五校那幾列靠 subgrid 對齊三欄；沒有 subgrid 就照手機的排法（flex 換行），三個字的校名與區域看起來仍然對齊。 */
@supports not (grid-template-columns:subgrid) {
  .footer-campuses li { display: flex; flex-wrap: wrap; align-items: center; column-gap: 16px; }
}
</style>
