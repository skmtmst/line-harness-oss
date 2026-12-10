/** 削除できる配信状態。一覧・詳細の入口で同じ条件を使う。 */
export function canDeleteBroadcastStatus(status: string): boolean {
  return status === 'draft' || status === 'scheduled'
}
