'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import Button from '@/components/shared/button'
import { DetailContent, DetailField, DetailFields, DetailSection } from '@/components/shared/detail-content'
import Drawer from '@/components/shared/drawer'
import Notice from '@/components/shared/notice'
import StatusBadge from '@/components/shared/status-badge'
import { ApiError, api, type PhotoSafetyQueueItem } from '@/lib/api'
import { formatDateTime, formatNumber } from '@/lib/format'
import PhotoSafetyDrawer, { SAFETY_PERMISSION_REASON } from './safety-drawer'
import { SAFETY_STATUS_TONE, safetyNeedsAction, safetyStatusLabel } from './safety-model'

/** 一度に読む上限（API の上限と同じ）。これに届いたら「以上」を付ける。 */
export const SAFETY_QUEUE_LIMIT = 100

type QueueState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; items: PhotoSafetyQueueItem[]; full: boolean } | { kind: 'error' }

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
      const response = await api.nenMembers.photoSafetyQueue(accountId, { limit: SAFETY_QUEUE_LIMIT, offset: 0 })
      if (ticket !== generation.current) return
      const items = response.success ? response.data?.items : undefined
      setState(Array.isArray(items) ? { kind: 'ready', items, full: items.length >= SAFETY_QUEUE_LIMIT } : { kind: 'error' })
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
  if (state.kind !== 'ready') return null
  const items = state.items
  const needing = items.filter(item => safetyNeedsAction(item.status)).length
  // 判断が要る写真が無ければ、判断済みだけが残っていても帯は出さない。
  if (needing === 0) return null
  const waiting = items.filter(item => item.status === 'ready').length
  const more = state.full ? '以上' : ''
  // 判断済み（掲載してよい・掲載しない・隔離）は要対応と分け、下の「確認が済んだ写真」にまとめる。
  const decided = items.filter(item => !safetyNeedsAction(item.status))
  return <>
    <div className={bandClassName}><Notice tone="warn" data-photo-safety-band="count"
      action={<Button type="button" variant="secondary" size="compact" onClick={() => setListOpen(true)}>確認する</Button>}>
      安全確認が要る写真 {formatNumber(needing)}枚{more}{waiting > 0 ? `（判断待ち ${formatNumber(waiting)}枚${more}）` : ''}。確かめ終わるまで、どこにも出ません。
    </Notice></div>
    <Drawer open={listOpen && !selected} title="安全確認が要る写真" headerIcon={<ShieldCheck />}
      description={state.full ? `判断待ちの写真から順に、先頭の${formatNumber(SAFETY_QUEUE_LIMIT)}枚を並べています。` : '判断待ちの写真から順に並んでいます。'} onClose={() => setListOpen(false)}>
      <DetailContent>
        <DetailSection title={`要対応 ${formatNumber(needing)}枚${more}`}>
          <SafetyRows items={items.filter(item => safetyNeedsAction(item.status))} action="判断する" onOpen={setSelected} />
        </DetailSection>
        {decided.length > 0 ? <DetailSection title="確認が済んだ写真">
          <SafetyRows items={decided} action="履歴を見る" onOpen={setSelected} />
        </DetailSection> : null}
      </DetailContent>
    </Drawer>
    <PhotoSafetyDrawer open={Boolean(selected)} photoId={selected?.id ?? null} accountId={accountId}
      photoLabel={selected ? safetyQueueLabel(selected) : undefined} scanStatus={selected?.scanStatus} canDecide={canDecide}
      onClose={() => setSelected(null)} onChanged={() => void load()} />
  </>
}

function SafetyRows({ items, action, onOpen }: { items: PhotoSafetyQueueItem[]; action: string; onOpen: (item: PhotoSafetyQueueItem) => void }) {
  return <DetailFields>
    {items.map(item => <DetailField key={item.id} label={safetyQueueLabel(item)}>
      <StatusBadge tone={SAFETY_STATUS_TONE[item.status] ?? 'neutral'}>{safetyStatusLabel(item.status, { checking: item.checking, scanStatus: item.scanStatus })}</StatusBadge>
      {' '}<Button type="button" variant="text" size="compact" onClick={() => onOpen(item)}>{action}</Button>
    </DetailField>)}
  </DetailFields>
}
