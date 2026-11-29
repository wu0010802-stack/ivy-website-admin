<script setup lang="ts">
import { ZoomIn } from '@element-plus/icons-vue'

// 小技巧的一張截圖（2026-11-29 從 TipsView 拆出來）：整條一張的截圖與圖文教學每一步的截圖共用。
// 被縮小時整張可以點開看原本的大小；要不要給「放大」由頁面量寬度決定（TipsView 的 isShrunk）。
export interface TipShotImage { src: string; width: number; height: number; alt: string }

defineProps<{
  shot: TipShotImage
  /** 限高後照比例縮到的寬度（CSS 像素）；不限就不給 */
  maxWidth?: number | null
  zoomable?: boolean
  /** 圖下面的一行小字（示意圖要講明） */
  caption?: string
}>()

defineEmits<{ zoom: [] }>()
</script>

<template>
  <figure class="tip__shot" :style="maxWidth ? { maxWidth: `${maxWidth}px` } : undefined">
    <button v-if="zoomable" type="button" class="tip__zoom" @click="$emit('zoom')">
      <img
        :src="shot.src"
        :width="shot.width"
        :height="shot.height"
        :alt="shot.alt"
        loading="lazy"
        decoding="async"
      />
      <span class="tip__zoom-hint"><el-icon aria-hidden="true"><ZoomIn /></el-icon>放大</span>
    </button>
    <img
      v-else
      :src="shot.src"
      :width="shot.width"
      :height="shot.height"
      :alt="shot.alt"
      loading="lazy"
      decoding="async"
    />
    <figcaption v-if="caption" class="tip__caption">{{ caption }}</figcaption>
  </figure>
</template>

<style scoped>
/* 截圖的 width／height 是 CSS 像素（拍的時候 2 倍），不放大超過原寸。 */
.tip__shot {
  margin: 0;
  min-width: 0;
}

.tip__shot img {
  display: block;
  max-width: 100%;
  height: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
}

/* 截圖被縮小時整張可以點；右下角的「放大」讓人知道能點。 */
.tip__zoom {
  position: relative;
  display: block;
  max-width: 100%;
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: none;
  font: inherit;
  cursor: zoom-in;
}

.tip__zoom-hint {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line-strong);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink);
  font-size: var(--text-xs);
  font-weight: 600;
  box-shadow: var(--shadow-sm);
}

.tip__caption {
  margin-top: 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
