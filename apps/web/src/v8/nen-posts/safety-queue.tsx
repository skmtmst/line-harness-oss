'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import Button from '@/components/shared/button'
import { DetailContent, DetailField, DetailFields } from '@/components/shared/detail-content'
import Drawer from '@/components/shared/drawer'
import ListState from '@/components/shared/list-state'
import Notice from '@/components/shared/notice'
import StatusBadge from '@/components/shared/status-badge'
import { ApiError, api, type PhotoSafetyQueueItem } from '@/lib/api'
import { formatDateTime, formatNumber } from '@/lib/format'
import PhotoSafetyDrawer, { SAFETY_PERMISSION_REASON } from './safety-drawer'
import { SAFETY_STATUS_LABEL, SAFETY_STATUS_TONE } from './safety-model'

type QueueState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; items: PhotoSafetyQueueItem[] } | { kind: 'error' }

/** 1行の名前。ペット名が無ければ写真の受付日、それも無ければIDの頭で見分ける。 */
export function safetyQueueLabel(item: PhotoSafetyQueueItem): string {
  if (item.petName) return item.petName
  if (item.createdAt) return `${formatDateTime(item.createdAt)} の写真`
  return `写真 ${item.id.slice(0, 8)}`
}

/**
 * 審査の画面の「安全確認が要る写真」の入口。
 * 帯 → 一覧の右パネル → 1枚の判断の右パネル の順に開く。
 * 判断できない人には一覧を読まず、帯に理由と灰色のボタンだけを出す。
 */
export default function PhotoSafetyQueue({ accountId, canDecide, bandClassName }: { accountId: string | null; canDecide: boolean | null; /** 帯を出すときだけ付ける外側の余白（画面の型の行）。 */ bandClassName?: string }) {
  const [state, setState] = useState<QueueState>({ kind: 'idle' })
  const [listOpen, setListOpen] = useState(false)
  const [selected, setSelected] = useState<PhotoSafetyQueueItem | null>(null)
  const generation = useRef(0)

  const load = useCallback(async () => {
    const ticket = ++generation.current
    if (!accountId || canDecide !== true) { setState({ kind: 'idle' }); return }
    setState({ kind: 'loading' })
    try {
      const response = await api.nenMembers.photoSafetyQueue(accountId)
      if (ticket !== generation.current) return
      setState(response.success && Array.isArray(response.data) ? { kind: 'ready', items: response.data } : { kind: 'error' })
    } catch (error) {
      if (ticket !== generation.current) return
      // 権限が変わった・別店舗のときは、判断できない人と同じ扱いにする。
      setState(error instanceof ApiError && error.status === 403 ? { kind: 'idle' } : { kind: 'error' })
    }
  }, [accountId, canDecide])

  useEffect(() => { void load() }, [load])
  // アカウントが変わったら、開いている右パネルを閉じる（別店舗の写真を判断させない）。
  useEffect(() => { setListOpen(false); setSelected(null) }, [accountId])

  if (canDecide === false) {
    return <div className={bandClassName}><Notice tone="info" data-photo-safety-band="locked"
      action={<Button type="button" variant="secondary" size="compact" lockedReason={SAFETY_PERMISSION_REASON}>安全確認の一覧を開く</Button>}>
      安全確認が要る写真は、オーナーと掲載の管理者だけが見られます。
    </Notice></div>
  }
  if (state.kind === 'error') {
    return <div className={bandClassName}><Notice tone="warn" role="alert" data-photo-safety-band="error"
      action={<Button type="button" variant="secondary" size="compact" onClick={() => void load()}>読み直す</Button>}>
      安全確認が要る写真を読み込めませんでした。
    </Notice></div>
  }
  if (state.kind !== 'ready' || state.items.length === 0) return null

  const items = state.items
  const waiting = items.filter(item => item.status === 'ready').length
  return <>
    <div className={bandClassName}><Notice tone="warn" data-photo-safety-band="count"
      action={<Button type="button" variant="secondary" size="compact" onClick={() => setListOpen(true)}>確認する</Button>}>
      安全確認が要る写真 {formatNumber(items.length)}枚{waiting > 0 ? `（判断待ち ${formatNumber(waiting)}枚）` : ''}。確かめ終わるまで、どこにも出ません。
    </Notice></div>
    <Drawer open={listOpen && !selected} title="安全確認が要る写真" headerIcon={<ShieldCheck />}
      description="判断待ちの写真から順に並んでいます。" onClose={() => setListOpen(false)}>
      <DetailContent>
        {items.length === 0 ? <ListState kind="empty" title="安全確認が要る写真はありません" /> : <DetailFields>
          {items.map(item => <DetailField key={item.id} label={safetyQueueLabel(item)}>
            <StatusBadge tone={SAFETY_STATUS_TONE[item.status] ?? 'neutral'}>{item.checking ? '確認中' : SAFETY_STATUS_LABEL[item.status] ?? '状態不明'}</StatusBadge>
            {' '}<Button type="button" variant="text" size="compact" onClick={() => setSelected(item)}>判断する</Button>
          </DetailField>)}
        </DetailFields>}
      </DetailContent>
    </Drawer>
    <PhotoSafetyDrawer open={Boolean(selected)} photoId={selected?.id ?? null} accountId={accountId}
      photoLabel={selected ? safetyQueueLabel(selected) : undefined} canDecide={canDecide}
      onClose={() => setSelected(null)} onChanged={() => void load()} />
  </>
}
