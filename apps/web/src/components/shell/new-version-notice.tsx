'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import Notice from '@/components/shared/notice'
import Button from '@/components/shared/button'
import { requestUnsavedAction } from '@/lib/unsaved-action'
import { commitOf, fetchPublishedCommit } from '@/lib/published-version'

/** 公開中の版を読み直す間隔。開いたままの画面が古いまま操作されないようにする。 */
export const VERSION_CHECK_INTERVAL_MS = 5 * 60 * 1000
export const NEW_VERSION_TEXT = '新しい版があります。画面を読み込み直してください。'
/** 自動の再読み込みを済ませた版。再読み込みの後も同じ版が新しいと出るとき、繰り返さないための印。 */
export const AUTO_RELOADED_KEY = 'musubo:auto-reloaded-for'

function alreadyReloadedFor(commit: string): boolean {
  try { return sessionStorage.getItem(AUTO_RELOADED_KEY) === commit } catch { return false }
}
/** 印を残せる環境か。残せない環境では自動の再読み込みをしない（同じ版のために繰り返すおそれがある）。 */
function canRemember(): boolean {
  try {
    const previous = sessionStorage.getItem(AUTO_RELOADED_KEY)
    sessionStorage.setItem(AUTO_RELOADED_KEY, previous ?? '')
    if (previous === null) sessionStorage.removeItem(AUTO_RELOADED_KEY)
    return true
  } catch {
    return false
  }
}
function rememberReloadFor(commit: string) {
  try { sessionStorage.setItem(AUTO_RELOADED_KEY, commit) } catch { /* canRemember で確かめ済み */ }
}

/**
 * 新しい版が配備されたら、読み込み直しを案内する帯。
 *
 * 静的書き出しの管理画面は、読み込み直すまで開いた時のプログラムを使い続ける。
 * 開いている間は5分ごとと、タブに戻った時に /version.json を読み、開いた時の版
 *（ビルドに埋めた git の SHA。手元などで無いときは最初に読めた版）と違えば帯を出す。
 * 取れないときは出さない。［×］で閉じた版の間は出さない。読み込み直しは、入力中の
 * 画面では未保存の確認を通す。
 *
 * 新しい版があると分かった後、アプリの中で別の画面へ移ったら（左メニュー・リンク・
 * router.push・戻る）、移った先の URL でページ全体を読み込み直す。画面の移動は未保存の
 * 確認を通った後にしか起きないので、入力の途中で消すことはない。同じ画面の中（クエリ・
 * hash だけの変化）では読み込み直さない。同じ版のために2回は読み込み直さない。
 * その印（sessionStorage）を残せない環境では自動の再読み込みはせず、帯の案内だけにする。
 */
export default function NewVersionNotice({
  className,
  buildCommit = process.env.APP_COMMIT_SHA_FULL,
  reloadTo = (url: string) => window.location.assign(url),
}: { className?: string; buildCommit?: string; reloadTo?: (url: string) => void }) {
  const pathname = usePathname()
  const lastPathname = useRef(pathname)
  const baseline = useRef<string | null>(commitOf(buildCommit))
  const [latest, setLatest] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)

  // 初回・定期・タブ復帰の取得が重なっても、最後に始めた取得の答えだけを使う（古い答えで消さない）。
  const requestSeq = useRef(0)
  const check = useCallback(async () => {
    const seq = ++requestSeq.current
    const published = await fetchPublishedCommit()
    if (seq !== requestSeq.current || !published) return
    if (!baseline.current) { baseline.current = published; return }
    setLatest(published === baseline.current ? null : published)
  }, [])

  useEffect(() => {
    void check()
    const timer = window.setInterval(() => { if (!document.hidden) void check() }, VERSION_CHECK_INTERVAL_MS)
    const onVisible = () => { if (!document.hidden) void check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [check])

  // 画面を移った直後（描く前）に、移った先の URL で読み込み直す。
  useLayoutEffect(() => {
    if (pathname === lastPathname.current) return
    lastPathname.current = pathname
    if (!latest || alreadyReloadedFor(latest) || !canRemember()) return
    // 印はページが本当に離れた時に残す。ブラウザの離脱確認でとどまった時は、次の移動でまた試す。
    const commit = latest
    window.addEventListener('pagehide', () => rememberReloadFor(commit), { once: true })
    reloadTo(window.location.href)
  }, [pathname, latest, reloadTo])

  if (!latest || latest === dismissed) return null
  return (
    <Notice
      className={className}
      tone="info"
      message={NEW_VERSION_TEXT}
      data-new-version-notice=""
      action={<Button type="button" onClick={() => requestUnsavedAction(() => window.location.reload())}>読み込み直す</Button>}
      onClose={() => setDismissed(latest)}
    />
  )
}
