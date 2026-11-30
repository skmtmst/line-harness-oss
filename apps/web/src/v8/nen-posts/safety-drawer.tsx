'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import Button from '@/components/shared/button'
import ConfirmDialog from '@/components/shared/confirm-dialog'
import { DetailContent, DetailField, DetailFields, DetailSection } from '@/components/shared/detail-content'
import Drawer from '@/components/shared/drawer'
import { Field, FieldError } from '@/components/shared/form-controls'
import ListState from '@/components/shared/list-state'
import MediaThumbnail from '@/components/shared/media-thumbnail'
import Notice from '@/components/shared/notice'
import StatusBadge from '@/components/shared/status-badge'
import { TextArea } from '@/components/shared/text-field'
import { notifySaved } from '@/components/shared/toast'
import type { ActionMenuItem } from '@/components/shared/action-menu'
import type { DetailActionsProps } from '@/components/shared/detail-actions'
import { ApiError, api, type PhotoSafetyHistory, type PhotoSafetyScanStatus } from '@/lib/api'
import { formatDateTime } from '@/lib/format'
import {
  SAFETY_PREVIEW_REQUIRED_REASON, SAFETY_STATUS_TONE, classifySafetyFailure, latestFingerprint, safetyActionState,
  safetyEventLabel, safetyFailureMessage, safetyStatusExplanation, safetyStatusLabel, shortFingerprint,
  type SafetyAction, type SafetyFailure,
} from './safety-model'

/** 結果が分からない・重なったあとに、読み直すまで操作を止める理由。 */
export const SAFETY_RELOAD_REQUIRED_REASON = '読み直してください。最新の状態を確かめてから操作できます'

/** 判断できない人に出す理由。ボタンは隠さず灰色にして、この吹き出しを付ける。 */
export const SAFETY_PERMISSION_REASON = 'オーナーと、掲載を管理する管理者だけが判断できます'

type Confirming = SafetyAction | null

const CONFIRM_TEXT: Record<SafetyAction, { title: string; description: string; label: string; busy: string }> = {
  recheck: { title: '安全確認をやり直しますか？', description: '画像の版を照らし合わせて確かめ直します。問題がなくても自動では掲載しません。結果を見て、人が判断します。', label: '再確認する', busy: '確かめています…' },
  approve: { title: 'この写真を掲載してよいと判断しますか？', description: '判断のあとは、審査・掲載の画面でこの写真を使えるようになります。判断した人と時刻は履歴に残ります。', label: '掲載してよい', busy: '記録しています…' },
  reject: { title: 'この写真を掲載しないと判断しますか？', description: 'この写真はどこにも出なくなります。判断した人と時刻は履歴に残ります。', label: '掲載しない', busy: '記録しています…' },
  interrupt: { title: '止まった確認を隔離しますか？', description: '11分以上止まっている確認を打ち切り、この写真を隔離します。隔離した写真はどこにも出ません。', label: '隔離する', busy: '隔離しています…' },
}

type LoadState = { kind: 'loading' } | { kind: 'ready'; history: PhotoSafetyHistory } | { kind: 'forbidden' } | { kind: 'missing' } | { kind: 'error' }

export default function PhotoSafetyDrawer({ open, photoId, accountId, photoLabel, scanStatus, canDecide, onClose, onChanged, now = Date.now }: {
  open: boolean
  photoId: string | null
  accountId: string | null
  /** 題の下に出す、どの写真かの手がかり（ペット名など）。 */
  photoLabel?: string
  /** null は権限をまだ確かめている間。そのあいだも押させない。 */
  canDecide: boolean | null
  /** 一覧の行の検査記録の状態。隔離と却下を見分けるのに使う。 */
  scanStatus?: PhotoSafetyScanStatus
  onClose: () => void
  /** 判断・再確認が記録されたあと。一覧を読み直すのに使う。 */
  onChanged?: () => void
  now?: () => number
}) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' })
  const [confirming, setConfirming] = useState<Confirming>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<SafetyFailure | null>(null)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  /** 担当の ID を名前に直す。読めなければ「担当者」と出し、ID はそのまま見せない。 */
  const [staffNames, setStaffNames] = useState<Record<string, string>>({})
  /** 結果が分からない・ほかの人と重なったあと。読み直しが成功するまで、判断と再確認を止める。 */
  const [stale, setStale] = useState(false)
  /** 二重押しの門。描き直しより前の2回目のクリックもここで止める。 */
  const inFlight = useRef(false)
  /** 写真・アカウントを切り替えたあとに、古い読み込みの結果を書き込まない。 */
  const generation = useRef(0)

  const reload = useCallback(async () => {
    const ticket = ++generation.current
    setFailure(null)
    if (!open || !photoId || !accountId) return
    if (canDecide !== true) { setLoad({ kind: 'forbidden' }); return }
    setLoad({ kind: 'loading' })
    try {
      const response = await api.nenMembers.photoSafetyHistory(photoId, accountId)
      if (ticket !== generation.current) return
      setLoad(response.success ? { kind: 'ready', history: response.data } : { kind: 'error' })
      if (response.success) setStale(false)
    } catch (error) {
      if (ticket !== generation.current) return
      setLoad(error instanceof ApiError && error.status === 403 ? { kind: 'forbidden' } : error instanceof ApiError && error.status === 404 ? { kind: 'missing' } : { kind: 'error' })
    }
  }, [open, photoId, accountId, canDecide])

  // 別の写真・別の店を開いたら、前の写真の「読み直してください」を持ち越さない（読み直しで最新を読むため）。
  useEffect(() => { setStale(false) }, [photoId, accountId])
  useEffect(() => { void reload() }, [reload])
  useEffect(() => {
    if (!open || !accountId || canDecide !== true) return
    let alive = true
    api.staff.list(accountId).then(response => {
      if (alive && response.success) setStaffNames(Object.fromEntries(response.data.map(member => [member.id, member.name])))
    }).catch(() => { /* 名前が読めなくても判断は続けられる */ })
    return () => { alive = false }
  }, [open, accountId, canDecide])
  const staffName = (id: string | null | undefined) => id ? staffNames[id] ?? '担当者' : null
  useEffect(() => { if (!open) { setConfirming(null); setReason(''); setReasonError('') } }, [open])

  const history = load.kind === 'ready' ? load.history : null
  /** 写真を見る口の仮の印。印と URL がそろったときだけ写真を出し、［掲載してよい］を押せるようにする。 */
  const previewSrc = history?.previewAvailable === true && history.previewUrl ? history.previewUrl : null
  const at = now()
  const allowed = canDecide === true && history !== null
  const lockedReason = canDecide === false || load.kind === 'forbidden' ? SAFETY_PERMISSION_REASON : undefined

  const state = (action: SafetyAction) => !history ? { available: false, reason: undefined }
    : stale ? { available: false, reason: SAFETY_RELOAD_REQUIRED_REASON }
      : safetyActionState(history, action, at, { previewAvailable: Boolean(previewSrc) })
  const actionButton = (action: SafetyAction, props: { variant?: 'primary' | 'secondary' | 'text'; danger?: boolean } = {}) => {
    const { available, reason: stateReason } = state(action)
    return <Button type="button" variant={props.variant ?? 'secondary'} textTone={props.danger ? 'danger' : undefined}
      lockedReason={lockedReason}
      disabled={busy || (!lockedReason && (!allowed || !available))}
      // 理由は下の帯に1行で並べると操作名が切れるので、読み上げと吹き出し用の title に渡す。本文にも同じ説明を出す。
      aria-description={!lockedReason && allowed && !available ? stateReason : undefined}
      title={!lockedReason && allowed && !available ? stateReason : undefined}
      data-safety-action={action}
      onClick={() => { if (!inFlight.current && allowed && available) { setFailure(null); setConfirming(action) } }}>
      {CONFIRM_TEXT[action].label}
    </Button>
  }
  const menuItem = (action: SafetyAction): ActionMenuItem => {
    const { available, reason: stateReason } = state(action)
    return {
      id: `photo-safety-${action}`,
      label: CONFIRM_TEXT[action].label,
      tone: action === 'reject' ? 'danger' : undefined,
      disabled: busy || Boolean(lockedReason) || !allowed || !available,
      lockedReason,
      disabledReason: !lockedReason && allowed && !available ? stateReason : undefined,
      onSelect: () => { if (!inFlight.current && allowed && available) { setFailure(null); setConfirming(action) } },
    }
  }

  const actions: DetailActionsProps = (() => {
    if (load.kind === 'loading' || load.kind === 'error' || load.kind === 'missing') return {}
    // 権限が無い人にも、判断の操作は隠さずに灰色で見せる。
    if (!history) return { primary: actionButton('approve', { variant: 'primary' }), secondary: actionButton('reject', { variant: 'text', danger: true }), menuItems: [menuItem('recheck')] }
    if (history.checking) {
      return state('interrupt').available
        ? { primary: actionButton('recheck', { variant: 'primary' }), secondary: actionButton('interrupt', { variant: 'text', danger: true }) }
        : { primary: actionButton('recheck', { variant: 'primary' }) }
    }
    switch (history.status) {
      case 'ready': return { primary: actionButton('approve', { variant: 'primary' }), secondary: actionButton('reject', { variant: 'text', danger: true }), menuItems: [menuItem('recheck')] }
      case 'missing':
      case 'pending': return { primary: actionButton('recheck', { variant: 'primary' }), menuItems: [menuItem('approve'), menuItem('reject')] }
      case 'reupload': return { primary: actionButton('approve', { variant: 'primary' }), menuItems: [menuItem('recheck')] }
      default: return {}
    }
  })()

  async function run(action: SafetyAction) {
    if (inFlight.current || !history || !photoId || !accountId || canDecide !== true) return
    if (action === 'interrupt' && !reason.trim()) { setReasonError('隔離する理由を入力してください'); return }
    inFlight.current = true
    setBusy(true)
    setFailure(null)
    const ticket = generation.current
    const base = { accountId, revision: history.revision }
    try {
      const response = action === 'recheck'
        ? await api.nenMembers.recheckPhotoSafety(photoId, base)
        : action === 'interrupt'
          ? await api.nenMembers.interruptPhotoSafety(photoId, { ...base, reason: reason.trim() })
          : await api.nenMembers.decidePhotoSafety(photoId, { ...base, decision: action === 'approve' ? 'approved' : 'rejected' })
      if (ticket !== generation.current) return
      setConfirming(null)
      setReason('')
      // 正常な HTTP で success: false が返っても、結果は分からない。読み直しが成功するまで止める。
      if (!response.success) { setFailure({ kind: 'unknown' }); setStale(true); return }
      notifySaved(action === 'recheck' ? '再確認しました。掲載するかは判断してください' : action === 'interrupt' ? '確認を隔離しました' : '判断を記録しました')
      onChanged?.()
      await reload()
    } catch (error) {
      if (ticket !== generation.current) return
      const kind = classifySafetyFailure(error)
      if (kind.kind === 'invalid' && action === 'interrupt') { setReasonError(kind.message); return }
      setConfirming(null)
      setFailure(kind)
      if (kind.kind === 'unknown' || kind.kind === 'conflict') setStale(true)
      // 再確認の結果が「出し直し」「確認失敗」なら、記録は進んでいるので状態だけ読み直す。
      if (kind.kind === 'reupload' || kind.kind === 'checkFailed') { onChanged?.(); await reload(); setFailure(kind) }
    } finally {
      // 成功のあとの読み直しで世代が進んでも、処理中の表示は必ず外す。
      setBusy(false)
      inFlight.current = false
    }
  }

  const failureBand = failure ? <Notice tone={failure.kind === 'unknown' || failure.kind === 'conflict' ? 'warn' : 'danger'} role="alert"
    action={failure.kind === 'unknown' || failure.kind === 'conflict' ? <Button type="button" variant="secondary" size="compact" onClick={() => void reload()}>読み直す</Button> : undefined}>
    {safetyFailureMessage(failure)}
  </Notice> : undefined

  const confirmText = confirming ? CONFIRM_TEXT[confirming] : null
  const fingerprint = history ? latestFingerprint(history.events) : null

  return <>
    <Drawer open={open && Boolean(photoId)} title="安全確認の判断" headerIcon={<ShieldCheck />} description={photoLabel}
      busy={busy} onClose={onClose} actions={actions} band={failureBand}>
      {load.kind === 'loading' ? <ListState kind="loading" loadingShape="list" /> : null}
      {load.kind === 'error' ? <ListState kind="error" title="安全確認の状態を読み込めませんでした" description="通信状態を確かめて、もう一度読み込んでください。" onRetry={() => void reload()} /> : null}
      {load.kind === 'missing' ? <ListState kind="error" title="この写真は見つかりませんでした" description="削除されたか、別のアカウントの写真です。もう一度読み直してください。" onRetry={() => void reload()} /> : null}
      {load.kind === 'forbidden' ? <DetailContent>
        <Notice tone="info">{SAFETY_PERMISSION_REASON}。判断が必要なときは、オーナーか掲載を管理する管理者に頼んでください。</Notice>
      </DetailContent> : null}
      {history ? <DetailContent>
        <DetailSection title="写真">
          {previewSrc ? <MediaThumbnail kind="image" src={previewSrc} alt={photoLabel ? `${photoLabel}の写真` : '確認する写真'} />
            : <Notice tone="info">{history.status === 'ready' ? `${SAFETY_PREVIEW_REQUIRED_REASON}。いまは写真をここに出せません。` : '安全確認が済むまで、写真はここに出せません。'}</Notice>}
        </DetailSection>
        <DetailSection title="状態">
          <DetailFields>
            <DetailField label="いまの状態"><StatusBadge tone={SAFETY_STATUS_TONE[history.status] ?? 'neutral'}>{safetyStatusLabel(history.status, { checking: history.checking, scanStatus })}</StatusBadge></DetailField>
            <DetailField label="説明" multiline>{safetyStatusExplanation(history.status, scanStatus)}</DetailField>
            {history.checking ? <DetailField label="確認中">{history.checkingAt ? `${formatDateTime(history.checkingAt)} から` : '時刻不明'}{history.checkingBy ? `（${staffName(history.checkingBy)}）` : ''}。終わってから読み直してください</DetailField> : null}
          </DetailFields>
        </DetailSection>
        <DetailSection title="画像の版">
          <DetailFields>
            <DetailField label="審査用の版">{history.reviewVersion !== undefined ? `第${history.reviewVersion}版` : '—'}</DetailField>
            <DetailField label="確かめた原本の指紋"><span title={fingerprint ?? undefined}>{shortFingerprint(fingerprint) ?? 'まだ確かめていません'}</span></DetailField>
            <DetailField label="記録の版">{history.revision}</DetailField>
          </DetailFields>
        </DetailSection>
        <DetailSection title="履歴">
          {history.events.length === 0 ? <p>まだ操作の記録はありません。</p> : <DetailFields>
            {[...history.events].reverse().map((event, index) => <DetailField key={`${event.created_at}-${index}`} label={formatDateTime(event.created_at)} note={event.reason ?? undefined}>
              {safetyEventLabel(event)}{event.actor_id ? `（${staffName(event.actor_id)}）` : ''}
            </DetailField>)}
          </DetailFields>}
        </DetailSection>
      </DetailContent> : null}
    </Drawer>
    {confirmText && confirming ? <ConfirmDialog open title={confirmText.title} description={confirmText.description}
      confirmLabel={confirmText.label} busyLabel={confirmText.busy} busy={busy}
      destructive={confirming === 'reject' || confirming === 'interrupt'} confirmIcon={confirming === 'reject' || confirming === 'interrupt' ? <ShieldCheck size={16} /> : undefined}
      onCancel={() => { if (!busy) { setConfirming(null); setReasonError('') } }}
      onConfirm={() => { void run(confirming) }}>
      {confirming === 'interrupt' ? <Field label="隔離する理由" required>
        <TextArea id="photo-safety-interrupt-reason" size="short" rows={3} value={reason} invalid={Boolean(reasonError)}
          aria-describedby={reasonError ? 'photo-safety-interrupt-reason-error' : undefined}
          onChange={(event) => { setReason(event.target.value.slice(0, 500)); setReasonError('') }} />
        <FieldError id="photo-safety-interrupt-reason-error">{reasonError}</FieldError>
      </Field> : null}
    </ConfirmDialog> : null}
  </>
}
