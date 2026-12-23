<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { jumpToSection, type EditorSection } from '../composables/editorSections'

// 長編輯頁的段落目錄：桌機（1280 以上）在表單左側黏住、和官網不同的段落打點，
// 窄螢幕是表單上方一排可以橫捲的膠囊。捲動時用 IntersectionObserver 標出目前這段
// （jsdom 沒有這個 API，沒有就只在點選時標）。
const props = defineProps<{ sections: EditorSection[]; dirtyIds?: readonly string[] }>()
const dirty = computed(() => new Set(props.dirtyIds ?? []))

const active = ref<string | null>(null)
let observer: IntersectionObserver | null = null
const inView = new Set<string>()

function observe() {
  observer?.disconnect()
  inView.clear()
  if (typeof IntersectionObserver === 'undefined') return
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) inView.add(entry.target.id)
        else inView.delete(entry.target.id)
      }
      const first = props.sections.find((section) => inView.has(section.id))
      if (first) active.value = first.id
    },
    // 頁首約 64px；標題進到視窗上半部才算「目前這段」。
    { rootMargin: '-80px 0px -55% 0px' },
  )
  for (const section of props.sections) {
    const el = document.getElementById(section.id)
    if (el) observer.observe(el)
  }
}

onMounted(observe)
watch(() => props.sections.map((s) => s.id).join('|'), () => void nextTick(observe))
onBeforeUnmount(() => observer?.disconnect())

// 矮螢幕上目錄自己會捲：目前那一項換到看不到的地方時捲進來。只改目錄的 scrollTop，
// 不用 scrollIntoView（會連整頁一起捲，和使用者正在捲的頁面打架）。
const navEl = useTemplateRef<HTMLElement>('navEl')
/** 上下多留的距離：看得到還有前後的項目，捲回第一項時連「這一頁」也露出來。 */
const NAV_PEEK = 32
watch(active, () => {
  const nav = navEl.value
  const item = nav?.querySelector<HTMLElement>('a[aria-current]')
  if (!nav || !item || nav.scrollHeight <= nav.clientHeight) return
  const box = nav.getBoundingClientRect()
  const rect = item.getBoundingClientRect()
  if (rect.top < box.top) nav.scrollTop = Math.max(0, nav.scrollTop + rect.top - box.top - NAV_PEEK)
  else if (rect.bottom > box.bottom) nav.scrollTop += rect.bottom - box.bottom + NAV_PEEK
}, { flush: 'post' })

function go(section: EditorSection) {
  if (jumpToSection(section.id)) active.value = section.id
}
</script>

<template>
  <nav ref="navEl" class="section-nav" aria-label="這一頁的段落">
    <p class="section-nav__title" aria-hidden="true">這一頁</p>
    <ol>
      <li v-for="section in sections" :key="section.id">
        <a :href="`#${section.id}`" :aria-current="active === section.id ? 'location' : undefined" @click.prevent="go(section)">
          <span class="section-nav__label">{{ section.label }}</span>
          <span v-if="section.note" class="section-nav__note num">{{ section.note }}</span>
          <template v-if="dirty.has(section.id)"><span class="section-nav__dot" aria-hidden="true" /><span class="visually-hidden">（和官網不同）</span></template>
        </a>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.section-nav { margin: -8px 0 16px; min-width: 0; }
.section-nav__title { display: none; }
.section-nav ol { display: flex; gap: 8px; margin: 0; padding: 0 0 4px; list-style: none; overflow-x: auto; scrollbar-width: none; }
/* position:relative：（和官網不同）的報讀文字（.visually-hidden 是絕對定位）要以連結為準，不撐到外層。 */
.section-nav a { position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--ink-2); font-size: var(--text-base); white-space: nowrap; text-decoration: none; }
.section-nav a[aria-current] { border-color: var(--admin-accent); color: var(--admin-accent-hover); font-weight: 600; }
.section-nav__note { flex: none; color: var(--ink-3); font-size: var(--text-xs); font-weight: 400; }
.section-nav__dot { flex: none; width: 6px; height: 6px; margin-left: auto; border-radius: 50%; background: var(--brand-gold); box-shadow: 0 0 0 1px var(--brand-gold-ink); }

@media (min-width: 1280px) {
  /* 章節多、螢幕矮時目錄比畫面高，最後幾條會被黏底動作列蓋住點不到：限高、自己捲。 */
  .section-nav { position: sticky; top: 88px; margin: 0; max-height: calc(100svh - 88px - var(--editor-actions-h, 88px)); overflow-y: auto; scrollbar-width: thin; }
  .section-nav__title { display: block; margin: 0 0 6px; font-size: var(--text-xs); color: var(--ink-3); }
  .section-nav ol { flex-direction: column; gap: 2px; overflow: visible; padding: 0; }
  .section-nav a { display: flex; min-height: 36px; padding: 6px 10px; border: 0; border-radius: var(--radius); background: none; white-space: normal; }
  .section-nav a[aria-current] { background: var(--el-color-primary-light-9); color: var(--admin-accent-hover); }
  /* 右側有預覽時目錄只有 152px 寬，長標題折行不要只剩一個字。 */
  .section-nav__label { text-wrap: balance; }
  /* 會捲的容器會裁掉外側的焦點框，改畫在裡面。 */
  .section-nav a:focus-visible { outline-offset: -2px; }
}
</style>
