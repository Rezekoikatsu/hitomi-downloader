// 預覽（Reze 修改版）：縮圖、用 HoneyView 開整本
import { Comic, commands } from './bindings.ts'

export const VIEWER_KEY = 'hitomi-downloader.viewerPath'
export const DEFAULT_VIEWER = 'C:\\Program Files\\Honeyview\\Honeyview.exe'

export function getViewerPath(): string {
  return localStorage.getItem(VIEWER_KEY) || DEFAULT_VIEWER
}
export function setViewerPath(p: string) {
  localStorage.setItem(VIEWER_KEY, p.trim().replace(/^"|"$/g, ''))
}

type MessageApi = {
  loading: (c: string, o?: { duration?: number }) => { destroy: () => void }
  error: (c: string) => unknown
  warning: (c: string) => unknown
}

let busy = false
/** 下載整本到暫存資料夾後，用看圖程式從第 startIndex 頁（0 起算）開啟 */
export async function openInViewer(comic: Comic, startIndex: number, message: MessageApi) {
  if (busy) {
    message.warning('上一本預覽還在下載中')
    return
  }
  busy = true
  const pages = Math.min(30, comic.files.length - startIndex)
  const m = message.loading(`下載預覽中（第 ${startIndex + 1} 頁起 ${pages} 頁）…`, { duration: 0 })
  try {
    const r = await commands.previewInViewer(comic, getViewerPath(), startIndex)
    if (r.status === 'error') {
      message.error(`預覽失敗：${r.error.err_message}`)
    } else if (r.data) {
      message.warning(r.data)
    }
  } finally {
    m.destroy()
    busy = false
  }
}
