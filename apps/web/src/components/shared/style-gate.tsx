'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import type { AccountStyle } from '@line-crm/shared'
import Button from './button'
import ListState from './list-state'
import { useAccount } from '@/contexts/account-context'
import { useAccountStyle } from '@/hooks/use-account-style'
import { styleTerm } from '@/lib/terms'

export type StyleRoute = {
  /** この画面を開けるスタイル。 */
  styles: readonly AccountStyle[]
  /** 案内に出す画面の名前。 */
  feature: string
  /** スタイルを選び終えていること（「あとで選ぶ」の店では開かない）も求める。 */
  requireSelected?: boolean
}

const RESTAURANT_FEATURES: Record<string, string> = {
  dashboard: '飲食店のダッシュボード',
  reservations: '予約台帳',
  tables: '座席・卓管理',
  inventory: '予約枠・在庫',
  menu: 'メニュー管理',
  delivery: 'デリバリー受注',
  google: '飲食店のGoogleビジネス',
  'line-followup': 'LINE来店フォロー',
  approvals: 'メニューの承認',
  'close-tasks': '他のサイトの枠を閉じる知らせ',
}

/** 統括から使う画面（店舗を足す・規約・組織）と古い入口の転送は、選んでいる店のスタイルで止めない。 */
const RESTAURANT_ORG_SEGMENTS = new Set(['stores', 'terms', 'organization'])

/**
 * URL ごとの「開けるスタイル」。ここに無い画面はスタイルで止めない（機能のオン・オフは別の門）。
 * 判断の表：design/v8/review/style-gate-table-1129.md。正本は docs/v8-requirements/styles.md §3。
 */
export function styleRouteForPath(path: string): StyleRoute | null {
  if (path === '/settings/booking-media') return { styles: ['restaurant'], feature: '予約サイト・グルメ媒体' }
  if (path === '/settings/delivery') return { styles: ['restaurant'], feature: 'デリバリー連携' }
  if (path === '/ec-commerce' || path.startsWith('/ec-commerce/')) return { styles: ['ec'], feature: 'EC連携', requireSelected: true }
  const restaurant = /^\/restaurant-test\/([^/]+)/.exec(path)
  if (restaurant && !RESTAURANT_ORG_SEGMENTS.has(restaurant[1])) {
    return { styles: ['restaurant'], feature: RESTAURANT_FEATURES[restaurant[1]] ?? '飲食店向けの画面' }
  }
  return null
}

function styleNames(styles: readonly AccountStyle[]): string {
  return styles.map(style => styleTerm(style, 'V01')).join('・')
}

/** スタイルに合わない画面を URL で直接開いた時の案内。機能オフの案内（FeatureDisabledScreen）と同じ枠。 */
export function StyleUnavailableScreen({ route, current }: { route: StyleRoute; current: AccountStyle | null }) {
  const now = current ? `いまのスタイル（${styleTerm(current, 'V01')}）` : 'スタイルを選ぶ前'
  return (
    <section className="rounded-card border border-hairline bg-canvas p-6 shadow-card-surface" data-style-unavailable={route.styles.join(',')}>
      <ListState
        kind="forbidden"
        title="このスタイルでは使えません"
        description={`${route.feature}は${styleNames(route.styles)}の店で使う画面です。${now}では使えません。`}
        action={<Button href="/" variant="secondary">ダッシュボードへ戻る</Button>}
      />
    </section>
  )
}

/**
 * 店のスタイルに合わない画面を URL で直接開いた時、中身を読み込まずに共通の案内を出す。
 * スタイルを確かめられない間（読み込み中・失敗・前に読めた値だけ）は中身を出さない。
 */
export default function StyleGate({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? ''
  const route = styleRouteForPath(pathname)
  const { selectedAccountId } = useAccount()
  const profile = useAccountStyle(route ? selectedAccountId : null)
  if (!route) return <>{children}</>
  if (profile.status === 'idle' || profile.status === 'loading') return <ListState kind="loading" />
  if (profile.status === 'error' || profile.stale) {
    return <ListState kind="error" title="使い方のスタイルを確認できませんでした" onRetry={profile.reload} />
  }
  const style = profile.data?.style ?? null
  const allowed = style !== null && route.styles.includes(style) && (!route.requireSelected || profile.data?.styleSelected === true)
  if (allowed) return <>{children}</>
  return <StyleUnavailableScreen route={route} current={style} />
}
