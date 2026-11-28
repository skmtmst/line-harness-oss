// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({
  path: '/restaurant-test/reservations',
  accountId: 'account-1' as string | null,
  status: 'ready' as 'idle' | 'loading' | 'ready' | 'error',
  style: 'restaurant' as string,
  styleSelected: true,
  stale: false,
  replace: vi.fn(),
  reload: vi.fn(),
  requestedAccount: [] as Array<string | null | undefined>,
}))

vi.mock('next/navigation', () => ({
  usePathname: () => fixture.path,
  useRouter: () => ({ replace: fixture.replace, push: vi.fn(), prefetch: vi.fn() }),
}))
vi.mock('@/contexts/account-context', () => ({ useAccount: () => ({ selectedAccountId: fixture.accountId }) }))
vi.mock('@/hooks/use-account-style', () => ({
  useAccountStyle: (accountId: string | null | undefined) => {
    fixture.requestedAccount.push(accountId)
    return {
      status: accountId ? fixture.status : 'idle',
      stale: fixture.stale,
      reload: fixture.reload,
      error: fixture.status === 'error' ? new Error('x') : null,
      data: fixture.status === 'ready' ? { style: fixture.style, styleSelected: fixture.styleSelected } : null,
    }
  },
}))
vi.mock('@/v8/settings/booking-media/screen', () => ({ default: () => <p>機能の中身</p> }))
vi.mock('@/v8/settings/delivery/delivery', () => ({ default: () => <p>機能の中身</p> }))

import StyleGate from './style-gate'
import RestaurantTestLayout from '@/app/restaurant-test/layout'
import EcCommerceLayout from '@/app/ec-commerce/layout'
import BookingMediaPage from '@/app/settings/booking-media/page'
import DeliveryPage from '@/app/settings/delivery/page'

const STYLES = ['standard', 'ec', 'restaurant', 'salon', 'consult', 'lesson'] as const
const NAMES: Record<(typeof STYLES)[number], string> = { standard: '標準', ec: 'EC', restaurant: '飲食店', salon: 'サロン', consult: '面談・相談', lesson: '教室・レッスン' }

function Content() { return <p>機能の中身</p> }

/** 実際の入口（layout・page）で描く。 */
function renderRoute(path: string) {
  fixture.path = path
  if (path === '/settings/booking-media') return render(<BookingMediaPage />)
  if (path === '/settings/delivery') return render(<DeliveryPage />)
  if (path.startsWith('/ec-commerce')) return render(<EcCommerceLayout><Content /></EcCommerceLayout>)
  if (path.startsWith('/restaurant-test')) return render(<RestaurantTestLayout><Content /></RestaurantTestLayout>)
  return render(<StyleGate><Content /></StyleGate>)
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_RESTAURANT_TEST_ENABLED', 'true')
  vi.stubEnv('NEXT_PUBLIC_GOOGLE_BUSINESS_ENABLED', 'true')
  fixture.accountId = 'account-1'
  fixture.status = 'ready'
  fixture.style = 'restaurant'
  fixture.styleSelected = true
  fixture.stale = false
  fixture.replace.mockClear()
  fixture.reload.mockClear()
  fixture.requestedAccount = []
})
afterEach(() => { cleanup(); vi.unstubAllEnvs() })

const RESTAURANT_ONLY = [
  '/restaurant-test/dashboard', '/restaurant-test/reservations', '/restaurant-test/tables', '/restaurant-test/inventory',
  '/restaurant-test/menu', '/restaurant-test/menu/edit', '/restaurant-test/delivery', '/restaurant-test/google',
  '/restaurant-test/line-followup', '/restaurant-test/approvals', '/restaurant-test/close-tasks',
  '/settings/booking-media', '/settings/delivery',
]

describe('6つのスタイルで、スタイル専用の画面を URL で直接開く', () => {
  it.each(STYLES)('%s：飲食店の画面は飲食店だけ開き、ほかは案内を出して移らない', style => {
    fixture.style = style
    for (const path of RESTAURANT_ONLY) {
      renderRoute(path)
      if (style === 'restaurant') {
        expect(screen.getByText('機能の中身'), path).toBeTruthy()
        expect(screen.queryByText('このスタイルでは使えません')).toBeNull()
      } else {
        expect(screen.queryByText('機能の中身'), path).toBeNull()
        expect(screen.getByText('このスタイルでは使えません'), path).toBeTruthy()
        expect(screen.getByText(new RegExp(`飲食店の店で使う画面です。いまのスタイル（${NAMES[style]}）では使えません。`))).toBeTruthy()
        expect(screen.getByRole('link', { name: 'ダッシュボードへ戻る' }).getAttribute('href')).toBe('/')
      }
      expect(fixture.replace).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it.each(STYLES)('%s：EC連携は EC を選び終えた店だけ開き、ほかは案内を出して /settings へ移らない', style => {
    fixture.style = style
    renderRoute('/ec-commerce')
    if (style === 'ec') {
      expect(screen.getByText('機能の中身')).toBeTruthy()
    } else {
      expect(screen.queryByText('機能の中身')).toBeNull()
      expect(screen.getByText(`EC連携はECの店で使う画面です。いまのスタイル（${NAMES[style]}）では使えません。`)).toBeTruthy()
    }
    expect(fixture.replace).not.toHaveBeenCalled()
  })

  it('EC を選びかけて「あとで」のままの店は EC連携を開かない', () => {
    fixture.style = 'ec'
    fixture.styleSelected = false
    renderRoute('/ec-commerce')
    expect(screen.queryByText('機能の中身')).toBeNull()
    expect(screen.getByText('このスタイルでは使えません')).toBeTruthy()
  })

  it.each(STYLES)('%s：統括から使う店舗追加・規約・組織はスタイルで止めない', style => {
    fixture.style = style
    for (const path of ['/restaurant-test/stores/new', '/restaurant-test/terms', '/restaurant-test/organization']) {
      renderRoute(path)
      expect(screen.getByText('機能の中身'), path).toBeTruthy()
      cleanup()
    }
  })

  it.each(STYLES)('%s：汎用予約・イベント・NEN などスタイルで決めない画面は門を通る', style => {
    fixture.style = style
    for (const path of ['/booking/bookings', '/booking/menus', '/events', '/nen/members', '/line-notifications']) {
      renderRoute(path)
      expect(screen.getByText('機能の中身'), path).toBeTruthy()
      cleanup()
    }
    expect(fixture.requestedAccount.every(id => id === null)).toBe(true)
  })
})

describe('スタイルを確かめられない間は中身を出さない', () => {
  it('読み込み中は中身も案内も出さない', () => {
    fixture.status = 'loading'
    renderRoute('/restaurant-test/reservations')
    expect(screen.queryByText('機能の中身')).toBeNull()
    expect(screen.queryByText('このスタイルでは使えません')).toBeNull()
  })

  it('読み込みに失敗した時と、前に読めた値しかない時は、読み直す口を出す', () => {
    for (const setup of [() => { fixture.status = 'error' }, () => { fixture.stale = true }]) {
      fixture.status = 'ready'
      fixture.stale = false
      setup()
      renderRoute('/settings/booking-media')
      expect(screen.queryByText('機能の中身')).toBeNull()
      expect(screen.getByText('使い方のスタイルを確認できませんでした')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: /読み/ }))
      expect(fixture.reload).toHaveBeenCalled()
      fixture.reload.mockClear()
      cleanup()
    }
  })

  it('同じ URL のまま飲食店から標準の店へ切り替えると、中身を消して案内に変える', () => {
    const view = renderRoute('/restaurant-test/reservations')
    expect(screen.getByText('機能の中身')).toBeTruthy()
    fixture.style = 'standard'
    view.rerender(<RestaurantTestLayout><Content /></RestaurantTestLayout>)
    expect(screen.queryByText('機能の中身')).toBeNull()
    expect(screen.getByText('このスタイルでは使えません')).toBeTruthy()
  })
})
