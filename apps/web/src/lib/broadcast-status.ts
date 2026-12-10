import type { ApiBroadcast } from '@/lib/api'

type BroadcastDeleteState = Pick<ApiBroadcast, 'status' | 'approvalStatus' | 'displayStatus'> & { fromHeadquarters?: boolean }

/** 承認待ち・期限切れ・統括配信を除き、下書きと予約中だけに削除を出す。 */
export function canDeleteBroadcastStatus(broadcast: BroadcastDeleteState): boolean {
  if (broadcast.fromHeadquarters === true) return false
  if (broadcast.approvalStatus === 'pending' || broadcast.approvalStatus === 'expired') return false
  const displayStatus = broadcast.displayStatus ?? broadcast.status
  return (broadcast.status === 'draft' || broadcast.status === 'scheduled')
    && (displayStatus === 'draft' || displayStatus === 'scheduled')
}
