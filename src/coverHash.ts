// 封面相似度（dHash）（Reze 修改版）
import { Comic } from './bindings.ts'
import { useStore } from './store.ts'

const cache = new Map<number, string>()

async function dhashFromUrl(url: string): Promise<string> {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 9
  canvas.height = 8
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, 9, 8)
  const d = ctx.getImageData(0, 0, 9, 8).data
  let bits = ''
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const p = (y * 9 + x) * 4
      const q = p + 4
      const g1 = d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114
      const g2 = d[q] * 0.299 + d[q + 1] * 0.587 + d[q + 2] * 0.114
      bits += g1 > g2 ? '1' : '0'
    }
  }
  return bits
}

export async function coverHash(comic: Comic): Promise<string | undefined> {
  const hit = cache.get(comic.id)
  if (hit) return hit
  const store = useStore()
  try {
    if (!store.covers.get(comic.id)) await store.loadCover(comic.id, comic.coverUrl)
    const url = store.covers.get(comic.id)
    if (!url) return undefined
    const h = await dhashFromUrl(url)
    cache.set(comic.id, h)
    return h
  } catch (e) {
    console.error('cover hash failed', e)
    return undefined
  }
}

export function hamming(a: string, b: string): number {
  let n = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++
  return n
}

/** 比對候選配對的封面，回傳相似的配對（id） */
export async function similarCoverPairs(
  pairs: [Comic, Comic][],
  threshold = 8,
  onProgress?: (done: number, total: number) => void,
): Promise<[number, number][]> {
  const need = new Map<number, Comic>()
  for (const [a, b] of pairs) {
    need.set(a.id, a)
    need.set(b.id, b)
  }
  const list = [...need.values()]
  let next = 0
  let done = 0
  const worker = async () => {
    while (next < list.length) {
      const c = list[next++]
      await coverHash(c)
      onProgress?.(++done, list.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  const out: [number, number][] = []
  for (const [a, b] of pairs) {
    const ha = cache.get(a.id)
    const hb = cache.get(b.id)
    if (ha && hb && hamming(ha, hb) <= threshold) out.push([a.id, b.id])
  }
  return out
}
