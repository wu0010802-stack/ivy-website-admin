<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useContentItem } from '../composables/useContentItem'
import type { HomeNewsPayload } from '../api/types'
import ContentEditor from '../components/ContentEditor.vue'
import { vReadonlyValues } from '../composables/readonlyValues'
import NewsEntriesEditor from '../components/NewsEntriesEditor.vue'
import HomeFilmsEditor from '../components/HomeFilmsEditor.vue'
import type { EditorSection } from '../composables/editorSections'
import { NEWS_LIMITS, NEWS_SECTION_IDS, normalizeArticle, normalizeEvent } from '../composables/newsContent'
import { normalizeHomeFilm } from '../composables/homeFilms'
import { usePublishedNewsHidden } from '../composables/usePublishedNewsHidden'

// 舊版消息沒有適用範圍、內文、推薦與活動時間：載入時換算成新欄位
// （跟後端讀舊版本的規則相同），再拍快照，才不會一打開就顯示有修改。
function normalize(payload: HomeNewsPayload): HomeNewsPayload {
  return {
    ...payload,
    articles: (payload.articles ?? []).map((a) => normalizeArticle(a as never)),
    events: (payload.events ?? []).map((e) => normalizeEvent(e as never)),
    home_display_count: payload.home_display_count ?? null,
    films: Array.isArray(payload.films) ? payload.films.map((f) => normalizeHomeFilm(f)) : null,
  }
}

const editor = useContentItem<HomeNewsPayload>(
  'home_news',
  { sample_note: '', articles: [], events: [], home_display_count: null, films: null },
  undefined,
  { normalize },
)

// 「網站標題與電話」把最新消息關掉時提醒：這裡照常可以編輯，但官網不顯示。
const newsHidden = usePublishedNewsHidden()
const isSample = computed(() => editor.form.value.sample_note.trim() !== '')
const navSections = computed<EditorSection[]>(() => [
  { id: NEWS_SECTION_IDS.articles, label: '最新消息', note: `${editor.form.value.articles.length} 則`, fields: ['sample_note', 'home_display_count', 'articles'] },
  { id: NEWS_SECTION_IDS.events, label: '近期活動', note: `${editor.form.value.events.length} 場`, fields: ['events'] },
  { id: 'section-news-films', label: '手機版活動影片', fields: ['films'] },
])

function clearSampleNote() {
  editor.form.value.sample_note = ''
}

onMounted(editor.load)
</script>

<template>
  <ContentEditor :editor="editor" :sections="navSections">
    <template #lead>
      首頁「最新消息」與「近期活動」，適用全校或指定幾校；活動<strong>日期過了會自動從官網下架</strong>。
    </template>
    <template #lead-more>
      各校自己的消息在「各校 → 各校消息與活動」。官網上的消息依日期新到舊排列。
      每一則也可以設定上架、下架日期，時間到官網自動顯示或隱藏，不用再回來發布一次。
      沒有消息時可以全部刪掉，官網會改列各校的粉絲專頁。
    </template>

    <el-form v-readonly-values="editor.readOnly.value" label-position="top" :disabled="editor.readOnly.value" @submit.prevent>
      <el-alert
        v-if="newsHidden"
        class="news-hidden-alert"
        type="warning"
        :closable="false"
        show-icon
        title="官網目前沒有顯示最新消息"
        style="margin-bottom: 16px"
      >
        這裡的消息與活動照常可以新增、修改、發布，內容都會留著。要讓官網顯示，請到「全站共用 → 網站標題與電話」把「最新消息」打開並發布。
      </el-alert>
      <el-alert
        v-if="isSample"
        type="warning"
        :closable="false"
        show-icon
        title="目前官網這一區標示為「示意內容」"
        style="margin-bottom: 16px"
      >
        換成真實的消息與活動後，把下方的示意說明清空，官網就不再標示「示意內容」。
        <el-button size="small" style="margin-left: 8px" @click="clearSampleNote">清空示意說明</el-button>
      </el-alert>
      <el-form-item label="示意說明（有內容時，官網在標題旁標示「示意內容」，並在區塊底部顯示這段文字）">
        <el-input v-model="editor.form.value.sample_note" type="textarea" :autosize="{ minRows: 1, maxRows: 3 }" placeholder="真實消息請留空" />
      </el-form-item>
      <el-form-item label="首頁最多放幾則消息">
        <el-input-number
          v-model="editor.form.value.home_display_count"
          :min="1"
          :max="NEWS_LIMITS.displayCount"
          :value-on-clear="null"
          placeholder="全部"
          controls-position="right"
        />
        <span class="field-help">不填就放全部消息。桌機首頁一次顯示 4 則、可依校區篩選，手機排成一列可左右滑。「所有最新消息」清單不受這個限制。</span>
      </el-form-item>

      <NewsEntriesEditor
        :articles="editor.form.value.articles"
        :events="editor.form.value.events"
        mode="global"
        :max-articles="NEWS_LIMITS.homeArticles"
        :max-events="NEWS_LIMITS.homeEvents"
        :read-only="editor.readOnly.value"
      />

      <h3 id="section-news-films" class="films-section" data-section-anchor tabindex="-1">手機版活動影片</h3>
      <p class="field-help">手機首頁把近期活動、最新消息與這些影片排成一列，點開可以一則接一則看（桌機不顯示）。檔案影片靜音播放，YouTube 影片點了才播。</p>
      <HomeFilmsEditor v-model:films="editor.form.value.films" :read-only="editor.readOnly.value" />
    </el-form>
  </ContentEditor>
</template>

<style scoped>
.films-section {
  margin: 24px 0 8px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  color: var(--ink-2);
}
</style>
