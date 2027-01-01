<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useContentItem } from '../composables/useContentItem'
import { useCampusContent } from '../composables/useCampusContent'
import type { CampusProfilePayload, FocusPointPayload, MediaAssetOut } from '../api/types'
import { mediaFocusUrl } from '../api/client'
import ContentEditor from '../components/ContentEditor.vue'
import { vReadonlyValues } from '../composables/readonlyValues'
import CampusSelect from '../components/CampusSelect.vue'
import GlyphHint from '../components/GlyphHint.vue'
import MediaSlotField from '../components/MediaSlotField.vue'
import FocusPicker from '../components/FocusPicker.vue'
import CampusTestimonialsEditor from '../components/CampusTestimonialsEditor.vue'
import { addressSearchUrl, mapUrlError } from '../composables/siteLinks'
import { contactPhoneError } from '../utils/contactPhone'
import { lineAccountKey, loadBookingLine } from '../composables/campusLine'
import { webUrlError } from '../composables/newsContent'
import type { EditorSection } from '../composables/editorSections'

const campus = ref('')
// 一句話簡介（intro）、詳細介紹（description）、Facebook 備註（fb_note）官網不顯示，
// 2026-10-08 連後端欄位一起拿掉；分校頁首屏焦點（hero_focus）分校頁拿掉後沒人讀，
// 2026-10-12 照辦。舊版本存著的值載入時丟掉，不會出現在「變更了哪些欄位」，存檔也不再
// 送出（後端同樣忽略）。
const editor = useContentItem<CampusProfilePayload>(
  'campus_profile',
  {
    name: '',
    district: '',
    address: '',
    phone: '',
    facebook: '',
    line: '',
    map_url: '',
    cover: null,
    card_focus: null,
    line_art: null,
    line_art_colour: null,
    instagram: '',
    youtube: '',
    // null＝關於頁的家長分享影片沿用官網內建；舊版本沒有這欄也是 null。
    testimonials: null,
  },
  campus,
  {
    normalize: (payload) => {
      const {
        intro: _intro,
        description: _description,
        fb_note: _fbNote,
        hero_focus: _heroFocus,
        ...rest
      } = payload as CampusProfilePayload & {
        intro?: string
        description?: string
        fb_note?: string
        hero_focus?: FocusPointPayload | null
      }
      return rest
    },
  },
)

// 段落目錄（2026-10-06 方向 D）：每段列出它編輯的欄位，和官網不同時目錄打點。
const navSections = computed<EditorSection[]>(() => [
  { id: 'section-profile-basic', label: '基本資料', fields: ['name', 'district', 'address', 'map_url', 'phone'] },
  { id: 'section-profile-cover', label: '封面照片與建築線稿', fields: ['cover', 'card_focus', 'line_art', 'line_art_colour'] },
  { id: 'section-profile-social', label: '社群', fields: ['facebook', 'line', 'instagram', 'youtube'] },
  { id: 'section-profile-voices', label: '家長分享影片', fields: ['testimonials'] },
])

// 官網內建的五校封面（沒換封面時也能只調兩個版位的焦點）。
const BUILTIN_COVERS: Record<string, string> = {
  yihua: 'yihua-exterior-v2',
  minghua: 'minghua-enhanced-v1',
  chongde: 'chongde-enhanced-v1',
  international: 'international-enhanced-v1',
  renwu: 'renwu-enhanced-v1',
}
const builtinCover = computed(() => (BUILTIN_COVERS[campus.value] ? `/assets/${BUILTIN_COVERS[campus.value]}.webp` : ''))
const builtinLineArt = computed(() => (campus.value ? `/assets/campus-line-art-${campus.value}.webp` : ''))
const builtinLineArtColour = computed(() => (campus.value ? `/assets/campus-line-art-${campus.value}-colour.webp` : ''))
// 封面版位目前的素材（MediaSlotField 載入後回報；換封面、切校區時跟著換）。
const coverAsset = ref<MediaAssetOut | null>(null)
const currentCoverAsset = computed(() => {
  const cover = editor.form.value.cover
  return cover && coverAsset.value?.id === cover.media_id ? coverAsset.value : null
})
// 點焦點用的封面（換了封面用素材的縮圖——舊縮圖沒依拍攝方向轉正時用原檔；沒換用內建照片）。
// 換了封面、素材還在載入時先不顯示，免得在另一張照片上點。
const coverSrc = computed(() => {
  if (!editor.form.value.cover) return builtinCover.value
  return currentCoverAsset.value ? mediaFocusUrl(currentCoverAsset.value) : ''
})
// 版位焦點沒設時官網實際用的位置：沒換封面＝內建位置（web fixture 的 panoramaPos，
// 沒有就是元件預設）；換了封面＝封面設定的焦點，再來是素材庫設定的
// 素材預設焦點（官網 slotPosition 的順序），都沒有才是元件預設。
const BUILTIN_CARD_FOCUS: Record<string, FocusPointPayload> = { yihua: { x: 50, y: 12 } }
const CARD_DEFAULT: FocusPointPayload = { x: 50, y: 55 }
const coverFocus = computed<FocusPointPayload | null>(() => {
  const cover = editor.form.value.cover
  return cover && cover.focus_x != null && cover.focus_y != null ? { x: cover.focus_x, y: cover.focus_y } : null
})
const assetFocus = computed<FocusPointPayload | null>(() => {
  const a = currentCoverAsset.value
  return a && a.crop_focus_x != null && a.crop_focus_y != null
    ? { x: Math.round(a.crop_focus_x * 100), y: Math.round(a.crop_focus_y * 100) }
    : null
})
const cardFallback = computed(() =>
  editor.form.value.cover
    ? (coverFocus.value ?? assetFocus.value ?? CARD_DEFAULT)
    : (BUILTIN_CARD_FOCUS[campus.value] ?? CARD_DEFAULT),
)
const fallbackLabel = computed(() => (editor.form.value.cover ? '預設位置（封面或素材的焦點）' : '官網原本的位置'))

const shell = useTemplateRef<InstanceType<typeof ContentEditor>>('shell')
const { visibleCampusKeys, campusLocked } = useCampusContent(editor, campus, shell)
// 「開啟看看」：填了地圖網址就開它，沒填開官網會用的地址搜尋。
const mapPreviewUrl = computed(() => {
  const form = editor.form.value
  if (form.map_url.trim()) return mapUrlError(form.map_url) ? '' : form.map_url.trim()
  return form.address.trim() ? addressSearchUrl(form.address) : ''
})

// 號碼會組成官網的撥號連結：格式不對先在欄位下方講，後端存檔時也會擋。沒改到的舊號碼不擋。
const phoneError = computed(() => {
  const stored = editor.item.value?.latest_revision?.payload?.phone
  return editor.readOnly.value ? '' : contactPhoneError(editor.form.value.phone, typeof stored === 'string' ? stored : '')
})

// 「各校預約方式」另外存了一個 LINE：不是同一個帳號時提醒，兩處要改成同一個。
const bookingLine = ref({ url: '', inUse: false })
watch(campus, async (key) => {
  bookingLine.value = { url: '', inUse: false }
  const line = key ? await loadBookingLine(key) : bookingLine.value
  if (campus.value === key) bookingLine.value = line
}, { immediate: true })
const lineMismatch = computed(() => {
  const line = editor.form.value.line ?? ''
  return line.trim() && bookingLine.value.url && lineAccountKey(line) !== lineAccountKey(bookingLine.value.url) ? bookingLine.value : null
})

// 校名、地址、參觀專線清空後官網的五校卡和預約頁會出現空白；存草稿照常
// 可以，發布由後端擋（publish_blocker）。這裡先在欄位下方講。
function blankError(value: string | null | undefined): string {
  if (editor.readOnly.value) return ''
  return (value ?? '').trim() ? '' : '官網會顯示空白，發布前要填'
}
</script>

<template>
  <ContentEditor
    ref="shell"
    :editor="editor"
    :sections="navSections"
    :placeholder="visibleCampusKeys.length === 0 ? '你的帳號沒有可編輯的校區。' : undefined"
  >
    <template #lead>各校在首頁五校區塊、選單與頁尾顯示的基本資料，以及關於頁「家長怎麼說」的家長分享影片。</template>
    <template #toolbar>
      <CampusSelect v-model="campus" :keys="visibleCampusKeys" :disabled="campusLocked" />
    </template>

    <el-form v-readonly-values="editor.readOnly.value" label-position="top" :disabled="editor.readOnly.value" @submit.prevent>
      <h3 id="section-profile-basic" class="form-section form-section--first" data-section-anchor tabindex="-1">基本資料</h3>
      <div class="field-row">
        <el-form-item label="校名" required :error="blankError(editor.form.value.name)">
          <el-input v-model="editor.form.value.name" placeholder="例如：義華校" />
          <!-- 首頁五校大標用官網標題字型 LINE Seed（2026-11-03 起不再是明體）。 -->
          <GlyphHint :value="editor.form.value.name" />
        </el-form-item>
        <el-form-item label="行政區" required :error="blankError(editor.form.value.district)">
          <el-input v-model="editor.form.value.district" placeholder="例如：鳳山區" />
        </el-form-item>
      </div>
      <el-form-item label="地址" required :error="blankError(editor.form.value.address)">
        <el-input v-model="editor.form.value.address" />
      </el-form-item>
      <el-form-item label="地圖連結（選填）" :error="mapUrlError(editor.form.value.map_url) ?? ''">
        <el-input v-model="editor.form.value.map_url" inputmode="url" placeholder="https://maps.app.goo.gl/…" />
        <span class="field-help">
          在 Google 地圖找到學校、按「分享」複製連結貼上。留空時官網用上面的地址搜尋；地址搜尋不準時才需要填。
          <a v-if="mapPreviewUrl" :href="mapPreviewUrl" target="_blank" rel="noopener noreferrer">開啟看看 ↗</a>
        </span>
      </el-form-item>
      <el-form-item label="參觀專線" required :error="blankError(editor.form.value.phone) || phoneError">
        <el-input v-model="editor.form.value.phone" inputmode="tel" placeholder="07-000-0000" />
        <span class="field-help">也會出現在頁首選單、頁尾、預約表單與家長修改頁。「各校預約方式」的洽詢電話原本是同一支時，發布後一起換。</span>
      </el-form-item>

      <h3 id="section-profile-cover" class="form-section" data-section-anchor tabindex="-1">封面照片與建築線稿</h3>
      <p class="field-help">沒選的沿用官網內建。封面在首頁五校卡與預約頁裁成不同比例，可以點選要保留的位置；沒換封面也能只調位置。</p>
      <el-form-item label="封面照片">
        <MediaSlotField
          v-model="editor.form.value.cover"
          :campus-key="campus"
          builtin="官網內建的校園外觀照"
          @asset="coverAsset = $event"
          :builtin-src="builtinCover"
          :focus="false"
          :disabled="editor.readOnly.value"
        />
      </el-form-item>
      <div class="field-row">
        <el-form-item label="首頁五校卡片、預約頁的裁切焦點">
          <FocusPicker
            v-if="coverSrc"
            v-model="editor.form.value.card_focus"
            :src="coverSrc"
            :fallback="cardFallback"
            :fallback-label="fallbackLabel"
            label="首頁五校卡片的裁切焦點"
            reset-label="改回預設位置"
            :previews="[{ label: '首頁卡片', ratio: '16 / 9' }, { label: '預約頁', ratio: '4 / 3' }]"
            :disabled="editor.readOnly.value"
          />
        </el-form-item>
      </div>
      <div class="field-row">
        <el-form-item label="建築線稿">
          <MediaSlotField
            v-model="editor.form.value.line_art"
            :campus-key="campus"
            builtin="官網內建的線稿"
            :builtin-src="builtinLineArt"
            :focus="false"
            :disabled="editor.readOnly.value"
          />
          <span class="field-help">首頁五校分頁上的小插圖，建議去背 PNG 或白底、橫式 3:2。</span>
        </el-form-item>
        <el-form-item label="建築線稿（上色版）">
          <MediaSlotField
            v-model="editor.form.value.line_art_colour"
            :campus-key="campus"
            builtin="上面的線稿（換了線稿時）或內建的上色版"
            :builtin-src="editor.form.value.line_art ? '' : builtinLineArtColour"
            :focus="false"
            :disabled="editor.readOnly.value"
          />
          <span class="field-help">選到這一校時疊上去的彩色版；沒選時用上面的線稿。</span>
        </el-form-item>
      </div>

      <h3 id="section-profile-social" class="form-section" data-section-anchor tabindex="-1">社群</h3>
      <p v-if="!editor.readOnly.value" class="field-help social-lead">
        貼完整網址（https:// 開頭），在瀏覽器打開該校的頁面、從網址列複製最準。只填這一校自己的帳號，不要填其他校或機構的；留空的平台官網不會顯示。
      </p>
      <!-- 網址邊打邊檢查（同消息連結的規則）：存檔時後端只說「網址格式不對」，不知道是哪一欄。 -->
      <el-form-item label="Facebook 粉絲專頁網址" :error="webUrlError(editor.form.value.facebook)">
        <el-input v-model="editor.form.value.facebook" inputmode="url" placeholder="https://www.facebook.com/…" />
      </el-form-item>
      <el-form-item label="LINE 官方帳號網址" :error="webUrlError(editor.form.value.line)">
        <el-input v-model="editor.form.value.line" inputmode="url" placeholder="https://lin.ee/…" />
        <span v-if="lineMismatch" class="field-help line-mismatch" role="status">和「各校預約方式」存的 LINE（{{ lineMismatch.url }}）不同，{{ lineMismatch.inUse ? '官網現在會同時出現兩個 LINE' : '改成用 LINE 預約時會同時出現兩個' }}。請先確認哪一個有人回覆，再把兩處改成同一個。</span>
      </el-form-item>
      <el-form-item label="Instagram 網址" :error="webUrlError(editor.form.value.instagram)">
        <el-input v-model="editor.form.value.instagram" inputmode="url" placeholder="https://www.instagram.com/…" />
      </el-form-item>
      <el-form-item label="YouTube 頻道網址" :error="webUrlError(editor.form.value.youtube)">
        <el-input v-model="editor.form.value.youtube" inputmode="url" placeholder="https://www.youtube.com/@…" />
      </el-form-item>

      <h3 id="section-profile-voices" class="form-section" data-section-anchor tabindex="-1">家長分享影片</h3>
      <p class="field-help voices-lead">
        關於常春藤頁第四章「家長怎麼說」的影片。五校輪流取：每校先取第 1 支，再取第 2 支，最多放 4 支，所以一校放再多也不會占滿整章。
      </p>
      <CampusTestimonialsEditor
        v-model:testimonials="editor.form.value.testimonials"
        :campus-key="campus"
        :read-only="editor.readOnly.value"
      />
    </el-form>
  </ContentEditor>
</template>

<style scoped>
.line-mismatch { color: var(--el-color-warning-dark-2); overflow-wrap: anywhere; }
.social-lead,
.voices-lead {
  margin: 0 0 12px;
}

.form-section {
  margin: 16px 0 12px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  color: var(--ink-2);
}

.form-section--first {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}
</style>
