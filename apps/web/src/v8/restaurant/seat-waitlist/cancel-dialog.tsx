'use client'
import { useRef, useState, type ReactNode } from 'react'
import { withHonorific } from '@line-crm/shared'
import Dialog from '@/components/shared/dialog'
import OperationTargetSummary from '@/components/shared/operation-target-summary'
import { notifyToast } from '@/components/shared/toast'
import { restaurantTestApi, type SeatWaitlistEntry } from '@/lib/restaurant-test-api'
import { describeActionFailure, useActionError } from '@/lib/use-action-error'

type Target = { entry: SeatWaitlistEntry; scope: string }

/**
 * 待ちを取り消す確かめの窓。開いた時の行の版（confirmation_revision）で送り、版が変わっていたら口が 409 で断る。
 * 失敗しても窓は閉じず、理由を窓の中に残して一覧を読み直す（やり直せる）。
 * アカウント・店を切り替えたら、前の窓は閉じ、残っていた押し口からも送らない。
 */
export function useSeatWaitlistCancel({ accountId, storeId, storeName, scope, reload }: {
  accountId: string
  storeId: string
  storeName?: string
  /** 一覧を読んだアカウント・店の印（useSeatWaitlist の scope）。 */
  scope: string
  reload: () => Promise<void>
}): { open: (entry: SeatWaitlistEntry) => void; dialog: ReactNode } {
  const [target, setTarget] = useState<Target | null>(null)
  const [busy, setBusy] = useState(false)
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const working = useRef(false)
  const action = useActionError(scope)

  const open = (entry: SeatWaitlistEntry) => {
    if (working.current) return
    action.clear()
    setTarget({ entry, scope })
  }
  const close = () => {
    if (working.current) return
    action.clear()
    setTarget(null)
  }
  const runCancel = async () => {
    if (!target || working.current || target.scope !== scopeRef.current) return
    const request = target.scope
    working.current = true
    setBusy(true)
    action.clear()
    try {
      const revision = target.entry.confirmation_revision
      if (revision === undefined || !Number.isSafeInteger(revision)) throw new Error('確認した版がありません')
      await restaurantTestApi.cancelSeatWaitlist(accountId, target.entry.id, revision)
      if (request !== scopeRef.current) return
      setTarget(null)
      notifyToast(`${withHonorific(target.entry.customer_name, 'さま')}のキャンセル待ちを取り消しました。`)
      await reload()
    } catch (caught) {
      if (request !== scopeRef.current) return
      action.setError(describeActionFailure(caught, '取り消し'))
      await reload()
    } finally {
      working.current = false
      if (request === scopeRef.current) setBusy(false)
    }
  }

  const shown = target && target.scope === scope ? target : null
  const dialog = (
    <Dialog
      open={shown !== null}
      title="キャンセル待ちを取り消しますか？"
      description={`${withHonorific(shown?.entry.customer_name ?? '', 'さま')}の待ちを取り消します。知らせた後の待ちなら、押さえていた席は次の方へ回ります。`}
      confirmLabel="取り消す"
      tone="destructive"
      confirmation
      busy={busy}
      error={action.error}
      onCancel={close}
      onConfirm={() => void runCancel()}
    >
      <OperationTargetSummary accounts={[{ id: accountId }]} store={{ id: storeId, name: storeName }} />
    </Dialog>
  )
  return { open, dialog }
}
