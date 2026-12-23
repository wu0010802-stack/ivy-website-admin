<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { useContentItem } from '../composables/useContentItem'
import { useCampusContent } from '../composables/useCampusContent'
import type { CampusNewsPayload } from '../api/types'
import ContentEditor from '../components/ContentEditor.vue'
import { vReadonlyValues } from '../composables/readonlyValues'
import CampusSelect from '../components/CampusSelect.vue'
import NewsEntriesEditor from '../components/NewsEntriesEditor.vue'
import type { EditorSection } from '../composables/editorSections'
import { NEWS_LIMITS, NEWS_SECTION_IDS, normalizeCampusArticle, normalizeCampusEvent } from '../composables/newsContent'
import { usePublishedNewsHidden } from '../composables/usePublishedNewsHidden'

// 各校自己的消息與活動（campus_news）：分校管理者與內容編輯只能編自己校，
// 官網和全站消息合併顯示。跨校與首頁推薦由總部在「最新消息與活動」決定。
function normalize(payload: CampusNewsPayload): CampusNewsPayload {
  return {
    articles: (payload.articles ?? []).map((a) => normalizeCampusArticle(a as never)),
    events: (payload.events ?? []).map((e) => normalizeCampusEvent(e as never)),
  }
}

// 總部把最新消息關掉時提醒：這裡照常可以編輯，但官網不顯示。
const newsHidden = usePublishedNewsHidden()
const campus = ref('')
const editor = useContentItem<CampusNewsPayload>('campus_news', { articles: [], events: [] }, campus, { normalize })
const shell = useTemplateRef<InstanceType<typeof ContentEditor>>('shell')
const { visibleCampusKeys, campusLocked } = useCampusContent(editor, campus, shell)
const navSections = computed<EditorSection[]>(() => [
  { id: NEWS_SECTION_IDS.articles, label: '最新消息', note: `${editor.form.value.articles.length} 則`, fields: ['articles'] },
  { id: NEWS_SECTION_IDS.events, label: '近期活動', note: `${editor.form.value.events.length} 場`, fields: ['events'] },
])
</script>

<template>
  <ContentEditor
    ref="shell"
    :editor="editor"
    :sections="navSections"
    :placeholder="visibleCampusKeys.length === 0 ? '你的帳號沒有可編輯的校區。' : undefined"
  >
    <template #lead>
      這一校自己的消息與活動，發布後和全站消息一起出現在官網首頁的「最新消息」「近期活動」，並標上校名。
    </template>
    <template #lead-more>要放上首頁的推薦消息、或同時適用好幾校的消息，請總部在「首頁 → 最新消息與活動」發布。</template>
    <template #toolbar>
      <CampusSelect v-model="campus" :keys="visibleCampusKeys" :disabled="campusLocked" />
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
        這裡的消息與活動照常可以新增、修改、發布，內容都會留著。總部把官網的「最新消息」打開之後，才會出現在官網。
      </el-alert>
      <NewsEntriesEditor
        :articles="editor.form.value.articles"
        :events="editor.form.value.events"
        mode="campus"
        :campus-key="campus"
        :max-articles="NEWS_LIMITS.campusArticles"
        :max-events="NEWS_LIMITS.campusEvents"
        :read-only="editor.readOnly.value"
      />
    </el-form>
  </ContentEditor>
</template>
