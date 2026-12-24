<script setup lang="ts">
import { computed, nextTick, useId, useTemplateRef } from 'vue'
import { ArrowRight, Delete, Plus } from '@element-plus/icons-vue'
import type { CampusNewsArticlePayload, CampusNewsEventPayload, NewsArticlePayload, NewsEventPayload } from '../api/types'
import { useTitleFontCoverage } from '../composables/useTitleFontCoverage'
import { IMAGE_HINTS } from '../composables/contentHints'
import { altAfterPick } from '../composables/mediaThumbs'
import { moveKeepingFocus } from '../composables/moveKeepingFocus'
import {
  eventTimeError,
  newArticle,
  newCampusArticle,
  newCampusEvent,
  newEvent,
  revealListItem,
  scheduleInvalid,
  scheduleState,
  useCollapsibleItems,
  webUrlError,
  NEWS_SECTION_IDS,
  type NewsMode,
} from '../composables/newsContent'
import { taipeiToday } from '../admissions/academic'
import LengthHint from './LengthHint.vue'
import MediaRefField from './MediaRefField.vue'
import NewsBodyEditor from './NewsBodyEditor.vue'
import ScopeField from './ScopeField.vue'

// 消息與活動清單的編輯（全站 home_news 與各校 campus_news 共用）。全站模式
// 多了適用校區與首頁推薦；各校模式的每一則都屬於目前選的校區。
const props = defineProps<{
  articles: (NewsArticlePayload | CampusNewsArticlePayload)[]
  events: (NewsEventPayload | CampusNewsEventPayload)[]
  mode: NewsMode
  maxArticles: number
  maxEvents: number
  campusKey?: string
  readOnly?: boolean
}>()

const missingGlyphs = useTitleFontCoverage()
const today = taipeiToday()
const isGlobal = computed(() => props.mode === 'global')
const featuredCount = computed(() => props.articles.filter((a) => (a as NewsArticlePayload).featured).length)

function asGlobal<T>(entry: T): T & NewsArticlePayload & NewsEventPayload {
  return entry as T & NewsArticlePayload & NewsEventPayload
}

const articlesList = useTemplateRef<HTMLElement>('articlesList')
const eventsList = useTemplateRef<HTMLElement>('eventsList')

// 每一則有十幾個欄位，全部攤開頁面會長到七八千 px：預設收合成「日期・標題」一行，
// 點開才編輯。新增的、存檔錯誤指到的會自動展開（revealListItem／revealContentPath）。
const collapse = useCollapsibleItems()
const uid = useId()
const allArticlesOpen = computed(() => props.articles.length > 0 && props.articles.every((a) => collapse.isOpen(a.id)))
const allEventsOpen = computed(() => props.events.length > 0 && props.events.every((e) => collapse.isOpen(e.id)))
function toggleAll(ids: string[], open: boolean) {
  collapse.setMany(ids, open)
}

// 有內文或照片的消息重打很費工，移除前先問一次；只有標題摘要的照舊一按就移除。
function articleHasContent(article: NewsArticlePayload | CampusNewsArticlePayload): boolean {
  return Boolean(article.image) || article.body.length > 0
}

function eventHasContent(event: NewsEventPayload | CampusNewsEventPayload): boolean {
  return [event.title, event.description, event.location, event.link_url].some((text) => Boolean(text?.trim()))
}

// 移除後按鈕跟著不見，焦點會掉回頁面開頭：移到補上來的那一則（沒有就上一則），清單空了停在標題。
async function removeEntry(kind: 'articles' | 'events', index: number) {
  const list: unknown[] = props[kind]
  list.splice(index, 1)
  await nextTick()
  const root = kind === 'articles' ? articlesList.value : eventsList.value
  const toggles = root?.querySelectorAll<HTMLElement>(':scope > [data-list-item] .repeat-item__toggle')
  const next = toggles?.[Math.min(index, toggles.length - 1)]
  ;(next ?? document.getElementById(NEWS_SECTION_IDS[kind]))?.focus()
}

// 新增的放最上面：官網依日期排序（推薦的消息依這裡的順序），這裡只是讓剛加的
// 那則不用捲到底才找得到。加完捲過去並聚焦標題（日期已預填今天）。
function addArticle() {
  props.articles.unshift(isGlobal.value ? newArticle() : newCampusArticle())
  void revealListItem(articlesList.value, '[data-list-item="0"]', '.news-item__title input')
}

function addEvent() {
  props.events.unshift(isGlobal.value ? newEvent() : newCampusEvent())
  void revealListItem(eventsList.value, '[data-list-item="0"]', '.news-event__title input')
}

function moveArticle(index: number, delta: number) {
  void moveKeepingFocus(props.articles, index, delta, articlesList.value)
}

function onAllDayChange(event: CampusNewsEventPayload, allDay: boolean) {
  if (allDay) {
    event.start_time = null
    event.end_time = null
  }
}
</script>

<template>
  <div class="section__title" style="margin-top: 20px">
    <h2 :id="NEWS_SECTION_IDS.articles" data-section-anchor tabindex="-1">最新消息</h2>
    <span class="hint">{{ articles.length }} / {{ maxArticles }} 則</span>
  </div>
  <p v-if="isGlobal" class="hint news-lead">
    勾「首頁推薦」的消息會依這裡的順序放在首頁（可用上移、下移調整）；
    一則都沒勾時，首頁照舊依日期新到舊放全部消息。
    <template v-if="featuredCount">目前推薦 {{ featuredCount }} 則。</template>
  </p>
  <div class="news-toolbar">
    <el-button v-if="!readOnly" :icon="Plus" :disabled="articles.length >= maxArticles" @click="addArticle">新增一則消息</el-button>
    <el-button v-if="articles.length > 1" text size="small" @click="toggleAll(articles.map((a) => a.id), !allArticlesOpen)">
      {{ allArticlesOpen ? '全部收合' : '全部展開' }}
    </el-button>
  </div>
  <p v-if="!articles.length" class="hint news-empty">目前沒有消息。</p>

  <div ref="articlesList" data-list="articles">
  <div
    v-for="(article, index) in articles"
    :key="article.id"
    class="repeat-item news-item"
    :class="{ 'is-collapsed': !collapse.isOpen(article.id) }"
    :data-list-item="index"
    @list-item-reveal="collapse.expand(article.id)"
  >
    <div class="repeat-item__head">
      <button
        type="button"
        class="repeat-item__index repeat-item__toggle"
        :aria-expanded="collapse.isOpen(article.id)"
        :aria-controls="`${uid}-article-${article.id}`"
        @click="collapse.toggle(article.id)"
      >
        <el-icon class="repeat-item__caret" aria-hidden="true"><ArrowRight /></el-icon>
        <b>{{ index + 1 }}</b>
        {{ article.date || '日期未填' }}{{ article.title ? `・${article.title}` : '・標題未填' }}
        <el-tag v-if="isGlobal && asGlobal(article).featured" size="small" type="success">首頁推薦</el-tag>
        <el-tag v-if="scheduleState(article, today) === 'upcoming'" size="small" type="warning">{{ article.show_from }} 起顯示</el-tag>
        <el-tag v-else-if="scheduleState(article, today) === 'expired'" size="small" type="info">已下架，官網不顯示</el-tag>
        <!-- 收合時欄位底下的錯誤看不到，標題列先標出來。 -->
        <el-tag v-if="scheduleInvalid(article)" size="small" type="danger">有欄位要修改</el-tag>
      </button>
      <span v-if="!readOnly" class="cell-actions">
        <el-button text size="small" :disabled="index === 0" :data-move-row="index" data-move-dir="-1" :aria-label="`上移「${article.title || `第 ${index + 1} 則消息`}」`" @click="moveArticle(index, -1)">上移</el-button>
        <el-button text size="small" :disabled="index === articles.length - 1" :data-move-row="index" data-move-dir="1" :aria-label="`下移「${article.title || `第 ${index + 1} 則消息`}」`" @click="moveArticle(index, 1)">下移</el-button>
        <el-popconfirm
          v-if="articleHasContent(article)"
          :title="`移除「${article.title || `第 ${index + 1} 則消息`}」？內文和照片要重新填。`"
          confirm-button-text="移除"
          cancel-button-text="先不要"
          confirm-button-type="danger"
          width="260"
          @confirm="removeEntry('articles', index)"
        >
          <template #reference>
            <el-button text size="small" type="danger" :icon="Delete" class="remove-action">移除</el-button>
          </template>
        </el-popconfirm>
        <el-button v-else text size="small" type="danger" :icon="Delete" class="remove-action" @click="removeEntry('articles', index)">移除</el-button>
      </span>
    </div>
    <div v-show="collapse.isOpen(article.id)" :id="`${uid}-article-${article.id}`" class="news-item__grid">
      <div class="news-item__photo" data-field="image">
        <MediaRefField
          v-model="article.image"
          :campus-key="campusKey"
          layout="stack"
          ratio="1.55"
          :clearable="false"
          required
          :disabled="readOnly"
          @picked="(asset, previous) => (article.alt = altAfterPick(article.alt, previous, asset))"
        >
          <template #hint><span class="field-help">{{ IMAGE_HINTS.news }}</span></template>
        </MediaRefField>
      </div>
      <div class="news-item__fields">
        <div class="field-row">
          <el-form-item label="日期">
            <el-date-picker v-model="article.date" type="date" value-format="YYYY-MM-DD" format="YYYY-MM-DD" :clearable="false" style="width: 100%" />
          </el-form-item>
          <el-form-item label="分類">
            <el-input v-model="article.category" placeholder="例如：校園日常" />
          </el-form-item>
        </div>
        <template v-if="isGlobal">
          <ScopeField :entry="asGlobal(article)" />
          <el-form-item>
            <el-checkbox :model-value="asGlobal(article).featured" @update:model-value="asGlobal(article).featured = Boolean($event)">
              首頁推薦（首頁只放推薦的消息）
            </el-checkbox>
          </el-form-item>
        </template>
        <el-form-item label="標題">
          <el-input v-model="article.title" class="news-item__title" />
          <LengthHint :value="article.title" rule="newsTitle" />
          <p v-if="missingGlyphs(article.title).length" class="glyph-hint">
            官網標題字型沒有「{{ missingGlyphs(article.title).join('') }}」，這幾個字會以系統字顯示。可以換個說法，或請工程補字。
          </p>
        </el-form-item>
        <el-form-item label="摘要（卡片、清單與沒有內文時的詳細頁顯示）">
          <el-input v-model="article.description" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" />
          <LengthHint :value="article.description" rule="newsDescription" />
        </el-form-item>
        <el-form-item label="內文（選填，點開消息時顯示在摘要下面）">
          <NewsBodyEditor :blocks="article.body" :campus-key="campusKey" :read-only="readOnly" />
        </el-form-item>
        <el-form-item label="圖片說明（給看不到照片的人）">
          <el-input v-model="article.alt" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" placeholder="例如：孩子在菜園裡澆水" />
          <span class="field-help">描述照片裡看得到的內容；換照片時會換成素材庫裡新照片的說明。</span>
        </el-form-item>
        <div class="field-row">
          <el-form-item label="上架日期（選填）">
            <el-date-picker v-model="article.show_from" type="date" value-format="YYYY-MM-DD" format="YYYY-MM-DD" placeholder="發布後立即顯示" clearable style="width: 100%" />
          </el-form-item>
          <el-form-item label="下架日期（選填，當天仍顯示）" :error="scheduleInvalid(article) ? '下架日期不能早於上架日期' : ''">
            <el-date-picker v-model="article.show_until" type="date" value-format="YYYY-MM-DD" format="YYYY-MM-DD" placeholder="不自動下架" clearable style="width: 100%" />
          </el-form-item>
        </div>
      </div>
    </div>
  </div>
  </div>

  <div class="section__title" style="margin-top: 28px">
    <h2 :id="NEWS_SECTION_IDS.events" data-section-anchor tabindex="-1">近期活動</h2>
    <span class="hint">{{ events.length }} / {{ maxEvents }} 筆</span>
  </div>
  <div class="news-toolbar">
    <el-button v-if="!readOnly" :icon="Plus" :disabled="events.length >= maxEvents" @click="addEvent">新增一筆活動</el-button>
    <el-button v-if="events.length > 1" text size="small" @click="toggleAll(events.map((e) => e.id), !allEventsOpen)">
      {{ allEventsOpen ? '全部收合' : '全部展開' }}
    </el-button>
  </div>
  <p v-if="!events.length" class="hint news-empty">目前沒有活動。</p>

  <div ref="eventsList" data-list="events">
  <div
    v-for="(event, index) in events"
    :key="event.id"
    class="repeat-item"
    :class="{ 'is-collapsed': !collapse.isOpen(event.id) }"
    :data-list-item="index"
    @list-item-reveal="collapse.expand(event.id)"
  >
    <div class="repeat-item__head">
      <button
        type="button"
        class="repeat-item__index repeat-item__toggle"
        :aria-expanded="collapse.isOpen(event.id)"
        :aria-controls="`${uid}-event-${event.id}`"
        @click="collapse.toggle(event.id)"
      >
        <el-icon class="repeat-item__caret" aria-hidden="true"><ArrowRight /></el-icon>
        <b>{{ index + 1 }}</b>
        {{ event.date || '日期未填' }}{{ event.title ? `・${event.title}` : '・名稱未填' }}
        <el-tag v-if="event.date && event.date < today" size="small" type="info">已過，官網不顯示</el-tag>
        <el-tag v-else-if="scheduleState(event, today) === 'upcoming'" size="small" type="warning">{{ event.show_from }} 起顯示</el-tag>
        <el-tag v-else-if="scheduleState(event, today) === 'expired'" size="small" type="info">已下架，官網不顯示</el-tag>
        <el-tag v-if="scheduleInvalid(event) || webUrlError(event.link_url)" size="small" type="danger">有欄位要修改</el-tag>
      </button>
      <template v-if="!readOnly">
        <el-popconfirm
          v-if="eventHasContent(event)"
          :title="`移除「${event.title || `第 ${index + 1} 筆活動`}」？填好的內容要重新填。`"
          confirm-button-text="移除"
          cancel-button-text="先不要"
          confirm-button-type="danger"
          width="260"
          @confirm="removeEntry('events', index)"
        >
          <template #reference>
            <el-button text size="small" type="danger" :icon="Delete">移除</el-button>
          </template>
        </el-popconfirm>
        <el-button v-else text size="small" type="danger" :icon="Delete" @click="removeEntry('events', index)">移除</el-button>
      </template>
    </div>
    <div v-show="collapse.isOpen(event.id)" :id="`${uid}-event-${event.id}`" class="news-event__body">
    <div class="field-row">
      <el-form-item label="日期">
        <el-date-picker v-model="event.date" type="date" value-format="YYYY-MM-DD" format="YYYY-MM-DD" :clearable="false" style="width: 100%" />
      </el-form-item>
      <el-form-item label="時間" :error="eventTimeError(event)">
        <div class="event-time">
          <el-checkbox v-model="event.all_day" @change="onAllDayChange(event, Boolean($event))">全天</el-checkbox>
          <template v-if="!event.all_day">
            <el-time-select v-model="event.start_time" start="07:00" end="21:00" step="00:15" placeholder="開始" aria-label="開始時間" />
            <el-time-select v-model="event.end_time" start="07:00" end="21:30" step="00:15" placeholder="結束（選填）" clearable aria-label="結束時間" />
          </template>
        </div>
      </el-form-item>
    </div>
    <ScopeField v-if="isGlobal" :entry="asGlobal(event)" />
    <el-form-item label="活動名稱">
      <el-input v-model="event.title" class="news-event__title" />
      <LengthHint :value="event.title" rule="eventTitle" />
      <p v-if="missingGlyphs(event.title).length" class="glyph-hint">
        官網標題字型沒有「{{ missingGlyphs(event.title).join('') }}」，這幾個字會以系統字顯示。
      </p>
    </el-form-item>
    <el-form-item label="活動說明">
      <el-input v-model="event.description" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" />
    </el-form-item>
    <el-form-item label="地點（選填）">
      <el-input v-model="event.location" maxlength="80" placeholder="例如：義華校 一樓大廳" />
    </el-form-item>
    <div class="field-row">
      <el-form-item label="相關連結（選填，例如報名表或活動詳情）" :error="webUrlError(event.link_url)">
        <el-input v-model="event.link_url" inputmode="url" placeholder="https://" />
      </el-form-item>
      <el-form-item label="連結文字">
        <el-input v-model="event.link_label" maxlength="20" placeholder="活動詳情" :disabled="readOnly || !event.link_url.trim()" />
      </el-form-item>
    </div>
    <div class="field-row">
      <el-form-item label="開始宣傳日期（選填）">
        <el-date-picker v-model="event.show_from" type="date" value-format="YYYY-MM-DD" format="YYYY-MM-DD" placeholder="發布後立即顯示" clearable style="width: 100%" />
      </el-form-item>
      <el-form-item label="提前下架日期（選填）" :error="scheduleInvalid(event) ? '下架日期不能早於上架日期' : ''">
        <el-date-picker v-model="event.show_until" type="date" value-format="YYYY-MM-DD" format="YYYY-MM-DD" placeholder="活動日過後自動下架" clearable style="width: 100%" />
      </el-form-item>
    </div>
    </div>
  </div>
  </div>
</template>

<style scoped>
.news-lead {
  margin: 0 0 12px;
}

.news-empty {
  margin: 12px 0 4px;
}

.news-item:first-of-type {
  margin-top: 12px;
}

.repeat-item__head {
  flex-wrap: wrap;
}

.news-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.news-toolbar .el-button + .el-button {
  margin-left: 0;
}

/* 移除和下移之間多留一點距離，少一點誤點。 */
.cell-actions .remove-action {
  margin-left: 8px;
}

.news-item__grid {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.news-item__fields {
  min-width: 0;
}

.news-item__photo {
  display: grid;
  gap: 6px;
}

.event-time {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.event-time :deep(.el-select) {
  width: 132px;
}

.glyph-hint {
  margin: 6px 0 0;
  font-size: var(--text-xs);
  line-height: 1.6;
  color: var(--el-color-warning-dark-2);
}

@media (max-width: 720px) {
  .news-item__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .news-item__photo {
    max-width: 240px;
  }
}
</style>
