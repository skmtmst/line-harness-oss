'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Notice from '@/components/shared/notice'
import Button from '@/components/shared/button'
import { requestUnsavedAction } from '@/lib/unsaved-action'
import { commitOf, fetchPublishedCommit } from '@/lib/published-version'

/** 公開中の版を読み直す間隔。開いたままの画面が古いまま操作されないようにする。 */
export const VERSION_CHECK_INTERVAL_MS = 5 * 60 * 1000
export const NEW_VERSION_TEXT = '新しい版があります。画面を読み込み直してください。'

/**
 * 新しい版が配備されたら、読み込み直しを案内する帯。
 *
 * 静的書き出しの管理画面は、読み込み直すまで開いた時のプログラムを使い続ける。
 * 開いている間は5分ごとと、タブに戻った時に /version.json を読み、開いた時の版
 *（ビルドに埋めた git の SHA。手元などで無いときは最初に読めた版）と違えば帯を出す。
 * 取れないときは出さない。［×］で閉じた版の間は出さない。読み込み直しは、入力中の
 * 画面では未保存の確認を通す。
 */
export default function NewVersionNotice({
  className,
  buildCommit = process.env.APP_COMMIT_SHA_FULL,
}: { className?: string; buildCommit?: string }) {
  const baseline = useRef<string | null>(commitOf(buildCommit))
  const [latest, setLatest] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)

  const check = useCallback(async () => {
    const published = await fetchPublishedCommit()
    if (!published) return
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
