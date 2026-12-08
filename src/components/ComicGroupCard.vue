<script setup lang="ts">
// 同名漫畫分組卡片（Reze 修改版）
import { computed, ref } from 'vue'
import { useStore } from '../store.ts'
import { ComicGroup, isDecensored } from '../grouping.ts'
import ComicCard from './ComicCard.vue'
import DownloadButton from './DownloadButton.vue'
import { Comic } from '../bindings.ts'
import { useMessage } from 'naive-ui'
import { openInViewer } from '../preview.ts'

const props = defineProps<{
  group: ComicGroup
  search: (query: string, pageNum: number) => Promise<void>
}>()

const store = useStore()
const expanded = ref<boolean>(false)
const message = useMessage()

const others = computed<Comic[]>(() => props.group.comics.slice(1))
const best = computed<Comic>(() => props.group.comics[0])

function pickComic(comic: Comic) {
  store.pickedComic = comic
  store.currentTabName = 'comic'
}

function shortDate(d: string): string {
  return (d || '').slice(0, 10)
}
</script>

<template>
  <div class="flex flex-col">
    <div class="relative">
      <comic-card :comic="group.merged" :search="search" />
      <div class="absolute top-1 right-1 flex gap-1 pointer-events-none">
        <n-tag v-if="isDecensored(best)" size="small" type="error" :bordered="false">無修正</n-tag>
        <n-tag v-if="others.some((c) => c.isDownloaded === true)" size="small" type="success" :bordered="false">
          已下載其他版本
        </n-tag>
        <n-tag v-if="group.comics.length > 1" size="small" type="info" :bordered="false">
          {{ group.comics.length }} 個版本・tag 已合併
        </n-tag>
      </div>
    </div>

    <div v-if="others.length > 0" class="ml-6 mt-1">
      <n-button text size="tiny" type="info" @click="expanded = !expanded">
        {{ expanded ? '▾ 收起其他版本' : `▸ 其他 ${others.length} 個版本` }}
      </n-button>
      <div v-if="expanded" class="flex flex-col gap-1 mt-1">
        <div
          v-for="c in others"
          :key="c.id"
          class="flex items-center gap-2 px-2 py-1 rounded bg-gray-1 hover:bg-gray-2 transition-colors">
          <n-tag v-if="isDecensored(c)" size="tiny" type="error" :bordered="false">無修正</n-tag>
          <div
            class="flex-1 min-w-0 truncate cursor-pointer hover:text-blue-5"
            :title="'點擊用看圖程式預覽\n' + c.title + (c.japaneseTitle ? '\n' + c.japaneseTitle : '')"
            @click="openInViewer(c, 0, message)">
            {{ c.title }}
          </div>
          <span class="text-gray-5 text-xs whitespace-nowrap">{{ c.languageLocalname }}</span>
          <span class="text-gray-5 text-xs whitespace-nowrap">{{ shortDate(c.date) }}</span>
          <span class="text-gray-5 text-xs whitespace-nowrap">{{ c.files.length }}P</span>
          <span class="text-gray-5 text-xs whitespace-nowrap">{{ c.tags.length }} tag</span>
          <n-button size="tiny" @click="pickComic(c)">詳情</n-button>
          <download-button size="tiny" :comic-id="c.id" :comic-downloaded="c.isDownloaded === true" />
        </div>
      </div>
    </div>
  </div>
</template>
