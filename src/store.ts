import { defineStore } from 'pinia'
import { Comic, commands, Config, SearchResult } from './bindings.ts'
import { ref } from 'vue'
import { CurrentTabName, ProgressData } from './types.ts'

export const useStore = defineStore('store', () => {
  const config = ref<Config>()
  const pickedComic = ref<Comic>()
  const currentTabName = ref<CurrentTabName>('search')
  const progresses = ref<Map<number, ProgressData>>(new Map())
  const covers = ref<Map<number, string>>(new Map())
  const searchResult = ref<SearchResult>()
  // 分組模式：每本漫畫 id → 同組的全部版本（下載時用來合併 tag）
  const groupOf = ref<Map<number, Comic[]>>(new Map())

  async function loadCover(id: number, url: string) {
    const result = await commands.getCoverData(url)
    if (result.status === 'error') {
      console.error(result.error)
      return
    }
    const coverData: number[] = result.data
    const coverBlob = new Blob([new Uint8Array(coverData)])
    const cover = URL.createObjectURL(coverBlob)
    covers.value.set(id, cover)
  }

  return { config, pickedComic, currentTabName, progresses, covers, loadCover, searchResult, groupOf }
})
