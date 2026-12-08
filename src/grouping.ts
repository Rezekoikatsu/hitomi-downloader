// 同名漫畫分組（Reze 修改版）
// 把譯名不同、版本不同（decensored / 不同翻譯組 / 最後多個「XX翻譯」）的同一部作品歸成一組，
// 組內依「decensored 優先 → 日期新的優先」排序，並合併整組的 tag。
import { Comic, Tag } from './bindings.ts'

export interface ComicGroup {
  key: string
  comics: Comic[] // 已排序，comics[0] 為推薦版本
  merged: Comic // 推薦版本 + 整組合併後的 tag / 角色 / 系列 / 社團
}

// 會被視為「版本差異」而不是作品名稱的字
const NOISE_WORDS = [
  'decensored', 'uncensored', 'censored', 'digital', 'colorized', 'colourized', 'full color', 'full colour',
  'chinese', 'english', 'korean', 'japanese', 'spanish', 'russian', 'thai', 'vietnamese', 'french', 'german',
  'portuguese', 'italian', 'indonesian', 'polish', 'textless', 'dl版', 'dl', 'ai translated', 'machine translated',
  '無修正', '无修正', '無修', '无修', '無碼', '无码', '修正版', '完全版', '中文', '中国語', '中國語', '中国翻訳', '中國翻譯',
  '中国翻译', '汉化', '漢化', '翻译', '翻譯', '个人汉化', '個人漢化', '机翻', '機翻', '重嵌', '去码', '去碼', '彩色化', '全彩',
]

export function isDecensored(c: Comic): boolean {
  if (/de-?censor|un-?censor|無修正|无修正|無修|无修|無碼|无码|去码|去碼/i.test(c.title + ' ' + c.japaneseTitle)) return true
  return c.tags.some((t) => /^(uncensored|decensored)$/i.test(t.tag))
}

function stripNoise(s: string): string {
  let out = s.normalize('NFKC').toLowerCase()
  // 開頭的 hitomi / nhentai ID，例如「1764122-[Meme50] ...」
  out = out.replace(/^\s*\d{5,}\s*[-_ ]\s*/, ' ')
  // 去掉括號內容：[] () {} 【】 （） 「」不去（常是標題本體）
  for (let i = 0; i < 3; i++) {
    out = out.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|【[^】]*】|〔[^〕]*〕/g, ' ')
  }
  for (const w of NOISE_WORDS) out = out.split(w).join(' ')
  // 結尾的「XX翻譯 / XX漢化組 / XX汉化」之類（例：... 熊貓翻譯）
  out = out.replace(/[\s\-_|丨/]*[^\s\-_|丨/]{0,12}(翻訳|翻譯|翻译|漢化組?|汉化组?|個人|个人|中譯|中译)\s*$/u, ' ')
  return out
}

function normKey(s: string): string {
  return stripNoise(s).replace(/[^\p{L}\p{N}]+/gu, '')
}

/** 一本漫畫的比對鍵：主標題、日文標題，以及「A | B」形式的每一段 */
function keysOf(c: Comic): string[] {
  const parts: string[] = []
  for (const t of [c.title, c.japaneseTitle]) {
    if (!t) continue
    parts.push(t)
    for (const p of t.split(/\s[|丨｜]\s|\s*\|\s*/)) parts.push(p)
  }
  const keys = new Set<string>()
  for (const p of parts) {
    const k = normKey(p)
    if (k.length >= 2) keys.add(k)
  }
  return [...keys]
}

/**
 * 集數簽名：標題裡的數字（1、1.5、2…）和前編／後編之類的字。
 * 只有簽名相同的才會被分在同一組，避免第 1 集、1.5 集、第 2 集被合併。
 */
const VOLUME_WORDS = /前編|後編|后编|中編|中编|上巻|下巻|上卷|下卷|完結編|完结编|総集編|总集编|番外編|番外编|after|extra|ex/giu
export function volumeSig(c: Comic): string {
  const t = stripNoise(c.title)
  const nums = (t.match(/\d+(?:\.\d+)?/g) ?? [])
    .map((n) => parseFloat(n))
    .filter((n) => n < 1000) // 年份、ID 之類的大數字不算集數
    .map((n) => String(n))
  const words = (t.match(VOLUME_WORDS) ?? []).map((w) => w.toLowerCase())
  return [...nums, ...words].join(',')
}

class UnionFind {
  p: number[]
  constructor(n: number) {
    this.p = Array.from({ length: n }, (_, i) => i)
  }
  find(x: number): number {
    while (this.p[x] !== x) {
      this.p[x] = this.p[this.p[x]]
      x = this.p[x]
    }
    return x
  }
  union(a: number, b: number) {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.p[rb] = ra
  }
}

export function compareVersions(a: Comic, b: Comic): number {
  const da = isDecensored(a) ? 1 : 0
  const db = isDecensored(b) ? 1 : 0
  if (da !== db) return db - da
  // hitomi 日期格式 "2024-08-01 10:00:00-05"，取前 19 字直接比字串即可
  const ta = (a.date || '').slice(0, 19)
  const tb = (b.date || '').slice(0, 19)
  if (ta !== tb) return ta < tb ? 1 : -1
  return b.tags.length - a.tags.length
}

function tagKey(t: Tag): string {
  return `${t.female ? 'f' : t.male ? 'm' : 't'}:${t.tag.toLowerCase()}`
}

function uniq(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const s of list) {
    const k = s.toLowerCase()
    if (!seen.has(k)) {
      seen.add(k)
      out.push(s)
    }
  }
  return out
}

/** 合併一組漫畫的資料到 base（回傳新物件，不修改原本的） */
export function mergeComicInfo(base: Comic, others: Comic[]): Comic {
  const all = [base, ...others]
  const tagMap = new Map<string, Tag>()
  for (const c of all) for (const t of c.tags) if (!tagMap.has(tagKey(t))) tagMap.set(tagKey(t), t)
  // 合併後如果有 decensored 版本以外的，"uncensored" tag 只保留在真的無碼的版本上
  if (!isDecensored(base)) {
    tagMap.delete('t:uncensored')
    tagMap.delete('t:decensored')
  }
  return {
    ...base,
    artists: uniq(all.flatMap((c) => c.artists)),
    groups: uniq(base.groups), // 社團 = 原作者社團，翻譯組不同不合併
    parodys: uniq(all.flatMap((c) => c.parodys)),
    characters: uniq(all.flatMap((c) => c.characters)),
    tags: [...tagMap.values()].sort((a, b) => tagKey(a).localeCompare(tagKey(b))),
  }
}

/** 適合用封面相似度再比對一次的組合：同作者、頁數相近、集數相容、目前不同組 */
export function coverCandidates(comics: Comic[], groups: ComicGroup[]): [Comic, Comic][] {
  const groupOf = new Map<number, string>()
  for (const g of groups) for (const c of g.comics) groupOf.set(c.id, g.key)
  const artist = (c: Comic) => c.artists.map((a) => a.toLowerCase()).sort().join('|')
  const out: [Comic, Comic][] = []
  for (let i = 0; i < comics.length; i++) {
    const a = comics[i]
    if (!artist(a)) continue
    for (let j = i + 1; j < comics.length; j++) {
      const b = comics[j]
      if (groupOf.get(a.id) === groupOf.get(b.id)) continue
      if (artist(a) !== artist(b)) continue
      if (Math.abs(a.files.length - b.files.length) > 4) continue
      const sa = volumeSig(a)
      const sb = volumeSig(b)
      if (sa && sb && sa !== sb) continue
      out.push([a, b])
    }
  }
  return out
}

export function groupComics(comics: Comic[], extraPairs: [number, number][] = []): ComicGroup[] {
  const n = comics.length
  const uf = new UnionFind(n)
  const keyOwner = new Map<string, number>()
  const keys = comics.map(keysOf)
  const sigs = comics.map(volumeSig)
  const coverOwner = new Map<string, number>()
  const hashSets = comics.map((c) => new Set(c.files.map((f) => f.hash)))
  const idIndex = new Map(comics.map((c, i) => [c.id, i]))

  comics.forEach((c, i) => {
    // 1. 任何一個標題鍵相同
    for (const k of keys[i]) {
      const kk = k + '#' + sigs[i] // 集數不同就算標題鍵相同也不合併
      const o = keyOwner.get(kk)
      if (o === undefined) keyOwner.set(kk, i)
      else uf.union(o, i)
    }
    // 2. 封面圖片 hash 相同，或有 3 頁以上的圖片 hash 相同（同一份原稿）
    const cover = c.files[0]?.hash
    if (cover) {
      const o = coverOwner.get(cover)
      if (o === undefined) coverOwner.set(cover, i)
      else uf.union(o, i)
    }
    // 3. hitomi 自己標記的其他語言版本
    for (const l of c.languages) {
      const j = idIndex.get(l.galleryid)
      if (j !== undefined) uf.union(i, j)
    }
  })

  // 多頁 hash 相同（要 3 頁以上，避免翻譯組共用的宣傳頁誤判）
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (uf.find(i) === uf.find(j)) continue
      const [small, big] = hashSets[i].size <= hashSets[j].size ? [hashSets[i], hashSets[j]] : [hashSets[j], hashSets[i]]
      let same = 0
      for (const h of small) if (big.has(h) && ++same >= 3) break
      if (same >= 3) uf.union(i, j)
    }
  }
  // 4. 外部提供的配對（封面相似度）
  for (const [a, b] of extraPairs) {
    const i = idIndex.get(a)
    const j = idIndex.get(b)
    if (i !== undefined && j !== undefined) uf.union(i, j)
  }

  const buckets = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const r = uf.find(i)
    if (!buckets.has(r)) buckets.set(r, [])
    buckets.get(r)!.push(i)
  }

  // 組的順序 = 該組最早出現在搜尋結果的位置（保持 hitomi 的排序）
  return [...buckets.values()]
    .sort((a, b) => a[0] - b[0])
    .map((idxs) => {
      const list = idxs.map((i) => comics[i]).sort(compareVersions)
      return {
        key: String(list[0].id),
        comics: list,
        merged: mergeComicInfo(list[0], list.slice(1)),
      }
    })
}
