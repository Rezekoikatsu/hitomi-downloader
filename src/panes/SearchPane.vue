<script setup lang="tsx">
import { computed, nextTick, ref, watch } from 'vue'
import { commands, Suggestion } from '../bindings.ts'
import { SelectOption, useMessage, useNotification } from 'naive-ui'
import ComicCard from '../components/ComicCard.vue'
import ComicGroupCard from '../components/ComicGroupCard.vue'
import { ComicGroup, coverCandidates, groupComics } from '../grouping.ts'
import { similarCoverPairs } from '../coverHash.ts'
import { Comic } from '../bindings.ts'
import { useStore } from '../store.ts'
import { useI18n } from '../utils.ts'
import { PhMagnifyingGlass, PhArrowRight } from '@phosphor-icons/vue'
import FloatLabelInput from '../components/FloatLabelInput.vue'

const { t } = useI18n()

const store = useStore()

const message = useMessage()
const notification = useNotification()

const searchInput = ref<string>('')
const searchInputRef = ref<InstanceType<typeof FloatLabelInput>>()
const comicIdInput = ref<string>('')
const currentPage = ref<number>(1)
const comicCardContainerRef = ref<HTMLElement>()
const {
  onSuggestionSelect,
  getSearchSuggestions,
  suggestionOptions,
  suggestionsShowing,
  dropdownFocused,
  dropdownX,
  dropdownY,
} = useSuggestion()

const searching = ref<boolean>(false)

// ---- 固定條件（Reze 修改版）：每次搜尋自動加上，例如 language:chinese ----
const FIXED_KEY = 'hitomi-downloader.fixedQuery'
const FIXED_ON_KEY = 'hitomi-downloader.fixedQueryOn'
const fixedQuery = ref<string>(localStorage.getItem(FIXED_KEY) ?? 'language:chinese')
const fixedOn = ref<boolean>(localStorage.getItem(FIXED_ON_KEY) !== '0')
watch(fixedQuery, (v) => localStorage.setItem(FIXED_KEY, v))
watch(fixedOn, (v) => localStorage.setItem(FIXED_ON_KEY, v ? '1' : '0'))
// ---- 搜尋歷史與最愛（Reze 修改版）----
const HISTORY_KEY = 'hitomi-downloader.searchHistory'
const FAV_KEY = 'hitomi-downloader.searchFavorites'
function loadList(k: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
const history = ref<string[]>(loadList(HISTORY_KEY))
const favorites = ref<string[]>(loadList(FAV_KEY))
const historyShowing = ref<boolean>(false)
watch(history, (v) => localStorage.setItem(HISTORY_KEY, JSON.stringify(v)), { deep: true })
watch(favorites, (v) => localStorage.setItem(FAV_KEY, JSON.stringify(v)), { deep: true })
function addHistory(q: string) {
  q = q.trim()
  if (!q) return
  history.value = [q, ...history.value.filter((x) => x !== q)].slice(0, 50)
}
function isFav(q: string): boolean {
  return favorites.value.includes(q.trim())
}
function toggleFav(q: string) {
  q = q.trim()
  if (!q) return
  favorites.value = isFav(q) ? favorites.value.filter((x) => x !== q) : [...favorites.value, q]
}
function moveFav(i: number, d: number) {
  const j = i + d
  if (j < 0 || j >= favorites.value.length) return
  const list = favorites.value.slice()
  ;[list[i], list[j]] = [list[j], list[i]]
  favorites.value = list
}
function useQuery(q: string) {
  historyShowing.value = false
  search(q, 1)
}

function withFixed(query: string): string {
  if (!fixedOn.value) return query
  const have = new Set(query.toLowerCase().split(/\s+/).filter(Boolean))
  const add = fixedQuery.value
    .split(/\s+/)
    .filter((w) => w && !have.has(w.toLowerCase()))
  return [...add, query].filter(Boolean).join(' ').trim()
}

// ---- 分組模式（Reze 修改版）----
const GROUP_KEY = 'hitomi-downloader.grouped'
const WINDOW_KEY = 'hitomi-downloader.groupWindow'
const grouped = ref<boolean>(localStorage.getItem(GROUP_KEY) !== '0')
const groupWindow = ref<number>(parseInt(localStorage.getItem(WINDOW_KEY) ?? '100') || 100)
const groups = ref<ComicGroup[]>([])
const groupLoading = ref<boolean>(false)
const COVER_KEY = 'hitomi-downloader.coverCompare'
const coverCompare = ref<boolean>(localStorage.getItem(COVER_KEY) !== '0')
const coverProgress = ref<string>('')
let groupToken = 0
const groupPage = ref<number>(1)
const groupWindowOptions = [50, 100, 200, 300].map((n) => ({ label: `每頁抓 ${n} 本來分組`, value: n }))
const groupTotalPage = computed<number>(() => {
  const ids = store.searchResult?.ids ?? []
  return Math.max(1, Math.ceil(ids.length / groupWindow.value))
})

watch(grouped, (v) => {
  localStorage.setItem(GROUP_KEY, v ? '1' : '0')
  if (v && store.searchResult !== undefined) loadGroupedPage(1)
})
watch(coverCompare, (v) => {
  localStorage.setItem(COVER_KEY, v ? '1' : '0')
  if (grouped.value && store.searchResult !== undefined) loadGroupedPage(groupPage.value)
})
watch(groupWindow, (v) => {
  localStorage.setItem(WINDOW_KEY, String(v))
  if (grouped.value && store.searchResult !== undefined) loadGroupedPage(1)
})

async function loadGroupedPage(pageNum: number) {
  if (store.searchResult === undefined) return
  const ids = store.searchResult.ids
  const slice = ids.slice((pageNum - 1) * groupWindow.value, pageNum * groupWindow.value)
  groupPage.value = pageNum
  groupLoading.value = true
  const token = ++groupToken
  coverProgress.value = ''
  try {
    const subPages = Math.ceil(slice.length / 25)
    const comics: Comic[] = []
    // 一次抓 2 個子頁（50 本），避免同時對 hitomi 發太多請求
    for (let p = 1; p <= subPages; p += 2) {
      const batch = [p, p + 1].filter((x) => x <= subPages).map((x) => commands.getPage(slice, x))
      for (const r of await Promise.all(batch)) {
        if (r.status === 'error') {
          console.error(r.error)
          continue
        }
        comics.push(...r.data.comics)
      }
    }
    const applyGroups = (extra: [number, number][]) => {
      groups.value = groupComics(comics, extra)
      const map = new Map<number, Comic[]>()
      for (const g of groups.value) for (const c of g.comics) map.set(c.id, g.comics)
      store.groupOf = map
    }
    applyGroups([])
    groupLoading.value = false
    // 第二階段：封面相似度（背景進行，完成後重新分組）
    if (coverCompare.value) {
      const pairs = coverCandidates(comics, groups.value)
      if (pairs.length > 0) {
        const extra = await similarCoverPairs(pairs, 8, (d, t) => {
          if (token === groupToken) coverProgress.value = `比對封面 ${d}/${t}`
        })
        if (token !== groupToken) return
        coverProgress.value = extra.length > 0 ? `封面比對：多合併 ${extra.length} 組` : ''
        if (extra.length > 0) applyGroups(extra)
      }
    }
  } finally {
    groupLoading.value = false
  }
  if (comicCardContainerRef.value !== undefined) {
    comicCardContainerRef.value.scrollTo({ top: 0, behavior: 'instant' })
  }
}

watch(
  () => store.searchResult,
  () => {
    if (comicCardContainerRef.value !== undefined) {
      comicCardContainerRef.value.scrollTo({ top: 0, behavior: 'instant' })
    }
  },
)

async function search(query: string, pageNum: number) {
  if (searching.value) {
    message.warning(() => t('search_pane.searching_warning'))
    return
  }

  searchInput.value = query
  currentPage.value = pageNum
  store.currentTabName = 'search'
  searching.value = true
  suggestionsShowing.value = false

  // TODO: support sort by popularity
  addHistory(query)
  const result = await commands.search(withFixed(query), pageNum, false)
  if (result.status === 'error') {
    console.error(result.error)
    searching.value = false
    return
  }
  store.searchResult = result.data

  searching.value = false
  if (grouped.value) await loadGroupedPage(1)
}

async function handlePageChange(pageNum: number) {
  if (store.searchResult === undefined) {
    return
  }
  if (grouped.value) {
    await loadGroupedPage(pageNum)
    return
  }

  currentPage.value = pageNum

  const result = await commands.getPage(store.searchResult.ids, pageNum)
  if (result.status === 'error') {
    console.error(result.error)
    return
  }

  store.searchResult = result.data
}

function getComicIdFromComicIdInput(): number | undefined {
  const comicIdString = comicIdInput.value.trim()
  // if it is a number, return it directly
  const comicId = parseInt(comicIdString)
  if (!isNaN(comicId)) {
    return comicId
  }
  // otherwise, extract it from the url
  const regex = /-(\d+).html/
  const match = comicIdString.match(regex)
  if (match === null || match[1] === null) {
    return
  }
  return parseInt(match[1])
}

async function pickComic() {
  const comicId = getComicIdFromComicIdInput()
  if (comicId === undefined) {
    notification.error({
      title: () => t('search_pane.comic_id_invalid'),
      description: () => t('search_pane.enter_comic_id_or_url'),
    })
    return
  }

  const result = await commands.getComic(comicId)
  if (result.status === 'error') {
    console.error(result.error)
    return
  }

  store.pickedComic = result.data
  store.currentTabName = 'comic'
}

function handleSearchInputKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    dropdownFocused.value = suggestionsShowing.value
  } else if (e.key === 'Enter') {
    if (!dropdownFocused.value) {
      search(searchInput.value.trim(), 1)
    }
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.stopPropagation()
  }
}

function handleSearchInputKeyup(e: KeyboardEvent) {
  const { key } = e
  if (key !== 'Enter' && key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'ArrowLeft' && key !== 'ArrowRight') {
    getSearchSuggestions()
  }
}

function useSuggestion() {
  const suggestionsShowing = ref<boolean>(false)
  const suggestions = ref<Suggestion[]>([])
  const dropdownFocused = ref<boolean>(false)

  const dropdownX = computed<number>(() => {
    const x = searchInputRef.value?.NInputRef?.inputElRef?.getBoundingClientRect().left
    return x ? x - 2 : 0
  })

  const dropdownY = computed<number>(() => {
    const y = searchInputRef.value?.NInputRef?.inputElRef?.getBoundingClientRect().bottom
    return y ? y - 2 : 0
  })

  watch(suggestionsShowing, (showing) => {
    if (!showing) {
      dropdownFocused.value = false
    }
  })

  const suggestionOptions = computed<SelectOption[]>(() => {
    return suggestions.value.map((suggestion) => {
      const { s, n, t } = suggestion
      return {
        label: () => (
          <div class="flex">
            <span class="font-bold">{s}</span>
            <span class="text-gray-5 px-1">({n})</span>
            <span class="ml-auto text-gray-5">{t}</span>
          </div>
        ),
        key: `${n}:${s.replace(' ', '_')}`,
      }
    })
  })

  async function getSearchSuggestions() {
    suggestionsShowing.value = false
    let lastWord = searchInput.value.split(' ').pop()
    if (lastWord === undefined || lastWord === '') {
      suggestions.value = []
      return
    }

    if (lastWord.startsWith('-')) {
      lastWord = lastWord.substring(1)
    }

    const result = await commands.getSearchSuggestions(lastWord)
    if (result.status === 'error') {
      console.error(result.error)
      return
    }

    suggestions.value = result.data
    suggestionsShowing.value = true
  }

  async function onSuggestionSelect(key: string) {
    const words = searchInput.value.split(' ')
    const isNegative = words.pop()?.startsWith('-')
    if (isNegative === true) {
      words.push(`-${key}`)
    } else {
      words.push(key)
    }

    searchInput.value = words.join(' ') + ' '
    suggestionsShowing.value = false

    await nextTick()
    searchInputRef.value?.NInputRef?.scrollTo({
      behavior: 'smooth',
      left: 10000,
    })
  }

  return {
    suggestionsShowing,
    suggestionOptions,
    getSearchSuggestions,
    onSuggestionSelect,
    dropdownFocused,
    dropdownX,
    dropdownY,
  }
}

defineExpose({ search })
</script>

<template>
  <div class="h-full flex flex-col gap-2">
    <n-input-group class="box-border px-2 pt-2">
      <FloatLabelInput
        :label="t('search_pane.search_by_query')"
        ref="searchInputRef"
        size="small"
        v-model:value="searchInput"
        clearable
        @keyup="handleSearchInputKeyup"
        @keydown="handleSearchInputKeydown" />
      <n-dropdown
        v-if="suggestionsShowing"
        :x="dropdownX"
        :y="dropdownY"
        size="small"
        :show="suggestionsShowing"
        :options="suggestionOptions"
        @select="onSuggestionSelect"
        @clickoutside="() => (suggestionsShowing = false)" />
      <n-button :loading="searching" type="primary" class="w-15%" size="small" @click="search(searchInput.trim(), 1)">
        <template #icon>
          <n-icon size="22">
            <PhMagnifyingGlass />
          </n-icon>
        </template>
      </n-button>
    </n-input-group>

    <div class="flex items-center gap-1 box-border px-2 text-sm flex-wrap">
      <n-button
        size="tiny"
        :type="isFav(searchInput) ? 'warning' : 'default'"
        :disabled="!searchInput.trim()"
        :title="isFav(searchInput) ? '從最愛移除目前的搜尋' : '把目前的搜尋加到最愛'"
        @click="toggleFav(searchInput)">
        {{ isFav(searchInput) ? '★ 已在最愛' : '☆ 加到最愛' }}
      </n-button>
      <n-popover v-model:show="historyShowing" trigger="click" placement="bottom-start" :width="520" scrollable style="max-height: 60vh">
        <template #trigger>
          <n-button size="tiny">歷史搜尋 ({{ history.length }})</n-button>
        </template>
        <div class="flex flex-col gap-1">
          <div v-if="history.length === 0" class="text-gray-5">還沒有搜尋紀錄</div>
          <div v-for="q in history" :key="q" class="flex items-center gap-1 hover:bg-gray-1 rounded px-1">
            <n-button text size="tiny" :type="isFav(q) ? 'warning' : 'default'" :title="isFav(q) ? '從最愛移除' : '加到最愛'" @click="toggleFav(q)">
              {{ isFav(q) ? '★' : '☆' }}
            </n-button>
            <div class="flex-1 min-w-0 truncate cursor-pointer hover:text-blue-5" :title="q" @click="useQuery(q)">{{ q }}</div>
            <n-button text size="tiny" title="刪除這筆紀錄" @click="history = history.filter((x) => x !== q)">×</n-button>
          </div>
          <n-button v-if="history.length > 0" size="tiny" class="mt-1" @click="history = []">清除全部歷史</n-button>
        </div>
      </n-popover>
      <span v-if="favorites.length > 0" class="text-gray-5 ml-1">最愛：</span>
      <n-tag
        v-for="(q, i) in favorites"
        :key="q"
        size="small"
        type="warning"
        closable
        class="cursor-pointer"
        :title="'點擊搜尋：' + q + '\n右鍵：往前移'"
        @click="useQuery(q)"
        @contextmenu.prevent="moveFav(i, -1)"
        @close="toggleFav(q)">
        {{ q }}
      </n-tag>
    </div>

    <div class="flex items-center gap-2 box-border px-2 text-sm">
      <n-switch v-model:value="fixedOn" size="small" />
      <span class="whitespace-nowrap">固定條件</span>
      <n-input
        v-model:value="fixedQuery"
        size="tiny"
        :disabled="!fixedOn"
        placeholder="每次搜尋都會自動加上，例如 language:chinese -tag:ai_generated" />
    </div>

    <n-input-group class="box-border px-2">
      <FloatLabelInput
        :label="t('search_pane.search_by_id')"
        class="text-align-left"
        size="small"
        v-model:value="comicIdInput"
        clearable
        @keydown.enter="pickComic" />
      <n-button type="primary" class="w-15%" size="small" @click="pickComic">
        <template #icon>
          <n-icon size="22">
            <PhArrowRight />
          </n-icon>
        </template>
      </n-button>
    </n-input-group>

    <div class="flex items-center gap-2 box-border px-2 text-sm">
      <n-switch v-model:value="grouped" size="small" />
      <span>同名漫畫分組（無修正、新的優先，tag 合併）</span>
      <n-select
        v-if="grouped"
        v-model:value="groupWindow"
        :options="groupWindowOptions"
        size="tiny"
        class="w-44 ml-auto" />
      <n-checkbox v-if="grouped" v-model:checked="coverCompare" size="small">比對封面</n-checkbox>
      <span v-if="grouped && coverProgress" class="text-blue-5 whitespace-nowrap">{{ coverProgress }}</span>
      <span v-if="grouped && store.searchResult !== undefined" class="text-gray-5 whitespace-nowrap">
        {{ groups.length }} 組 / 共 {{ store.searchResult.ids.length }} 本
      </span>
    </div>

    <n-spin
      v-if="store.searchResult !== undefined && grouped"
      :show="groupLoading"
      class="min-h-0 flex-1 flex flex-col"
      content-class="h-full flex flex-col">
      <div ref="comicCardContainerRef" class="flex flex-col gap-row-2 overflow-auto box-border px-2 h-full">
        <comic-group-card v-for="g in groups" :key="g.key" :group="g" :search="search" />
      </div>
    </n-spin>

    <div
      v-if="store.searchResult !== undefined && !grouped"
      ref="comicCardContainerRef"
      class="flex flex-col gap-row-2 overflow-auto box-border px-2">
      <comic-card
        v-for="(comic, index) in store.searchResult.comics"
        :key="comic.id"
        :search="search"
        v-model:comic="store.searchResult.comics[index]" />
    </div>

    <n-pagination
      v-if="store.searchResult !== undefined"
      class="box-border p-2 pt-0 mt-auto"
      :page-count="grouped ? groupTotalPage : store.searchResult.totalPage"
      :page="grouped ? groupPage : currentPage"
      @update:page="handlePageChange" />
  </div>
</template>
