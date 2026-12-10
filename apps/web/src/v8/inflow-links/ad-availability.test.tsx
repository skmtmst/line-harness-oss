// @vitest-environment happy-dom
import React from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const account = vi.hoisted(() => ({ id: 'account-a' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/inflow-links',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/contexts/account-context', () => ({
  useAccount: () => ({ selectedAccountId: account.id, accounts: [], loading: false }),
}))
vi.mock('@/components/shell/page-chrome', () => ({ usePageTitle: () => {}, usePageCrumbs: () => {} }))
vi.mock('@/lib/staff-role', async (original) => ({
  ...(await original<typeof import('@/lib/staff-role')>()), useStaffRole: () => 'owner',
}))

import AdConnectionsV8 from './ad-connections'
import AdHistoryV8 from './ad-history'
import AdsV8 from './ads'
import { FEATURE_DISABLED_EVENT } from '@/lib/api'

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
})
const failure = (status: number, code: string) => json({ success: false, error: { code, message: 'unavailable', requestId: 'test-ad-read', fieldErrors: [] }, featureId: 'external_integrations' }, status)
const ok = (url: URL) => {
  if (url.pathname.endsWith('/logs')) return json({ success: true, data: {
    items: [], total: 0, page: 1, limit: 20, summary: { sentLast30Days: 7, pendingLast30Days: 0, failedLast30Days: 0 },
  } })
  if (url.pathname === '/api/ad-costs') return json({ success: true, data: { rows: [], platforms: [], manualEntries: [] } })
  return json({ success: true, data: [] })
}
const unavailable = '未設定・広告連携は利用対象外です'
let featureEvent: ReturnType<typeof vi.fn>
beforeEach(() => {
  account.id = 'account-a'
  featureEvent = vi.fn()
  window.addEventListener(FEATURE_DISABLED_EVENT, featureEvent)
})
afterEach(() => {
  cleanup()
  window.removeEventListener(FEATURE_DISABLED_EVENT, featureEvent)
  vi.unstubAllGlobals()
})

// Each independently read endpoint must classify its own failure.
describe.each([
  { name: '広告とのつなぎ・対応表', Component: AdConnectionsV8, endpoint: '/api/ad-platforms/mappings', errorText: '対応表を読み込めませんでした' },
  { name: '広告とのつなぎ・集計', Component: AdConnectionsV8, endpoint: '/api/ad-platforms/logs', errorText: '広告への送信の数を読み込めませんでした' },
  { name: '広告とのつなぎ・媒体', Component: AdConnectionsV8, endpoint: '/api/ad-platforms', errorText: '広告への送信の数を読み込めませんでした' },
  { name: '広告への送信履歴', Component: AdHistoryV8, endpoint: '/api/ad-platforms/logs', errorText: '広告への送信履歴を読み込めませんでした' },
  { name: '広告連携', Component: AdsV8, endpoint: '/api/ad-platforms', errorText: '広告との接続状況を読み込めませんでした' },
])('$name', ({ Component, endpoint, errorText }) => {
  it.each([
    { status: 403, code: 'FEATURE_DISABLED', disabled: true },
    { status: 403, code: 'FORBIDDEN', disabled: false },
    { status: 500, code: 'INTERNAL_ERROR', disabled: false },
    { status: 500, code: 'FEATURE_DISABLED', disabled: false },
  ])('$status $code を区別して表示する', async ({ status, code, disabled }) => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      return url.pathname === endpoint ? failure(status, code) : ok(url)
    })
    render(<Component />)
    expect(await screen.findByText(disabled ? unavailable : errorText)).toBeTruthy()
    if (disabled) {
      expect(screen.queryByText(errorText)).toBeNull()
      expect(screen.getByText(/管理者に広告連携の利用設定と閲覧権限/)).toBeTruthy()
    } else expect(screen.queryByText(unavailable)).toBeNull()
    expect(featureEvent).not.toHaveBeenCalled()
  })

  it.each([200, 403, 500])('切り替え前の遅い%s応答で利用対象外の案内を上書きしない', async (status) => {
    let release!: (response: Response) => void
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname !== endpoint) return ok(url)
      const id = url.searchParams.get('lineAccountId') ?? url.searchParams.get('account_id')
      if (id === 'account-a') return new Promise<Response>((resolve) => { release = resolve })
      return failure(403, 'FEATURE_DISABLED')
    })
    const view = render(<Component />)
    await waitFor(() => expect(release).toBeTypeOf('function'))
    account.id = 'account-b'
    view.rerender(<Component />)
    expect(await screen.findByText(unavailable)).toBeTruthy()
    await act(async () => { release(status === 200 ? ok(new URL(`http://worker.test${endpoint}`)) : failure(status, status === 403 ? 'FEATURE_DISABLED' : 'INTERNAL_ERROR')) })
    expect(screen.getByText(unavailable)).toBeTruthy()
    expect(screen.queryByText(errorText)).toBeNull()
    expect(featureEvent).not.toHaveBeenCalled()
  })

  it('切り替え前の遅い利用対象外で、新しいアカウントの障害を隠さない', async () => {
    let release!: (response: Response) => void
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname !== endpoint) return ok(url)
      const id = url.searchParams.get('lineAccountId') ?? url.searchParams.get('account_id')
      if (id === 'account-a') return new Promise<Response>((resolve) => { release = resolve })
      return failure(500, 'INTERNAL_ERROR')
    })
    const view = render(<Component />)
    await waitFor(() => expect(release).toBeTypeOf('function'))
    account.id = 'account-b'
    view.rerender(<Component />)
    expect(await screen.findByText(errorText)).toBeTruthy()
    await act(async () => { release(failure(403, 'FEATURE_DISABLED')) })
    expect(screen.getByText(errorText)).toBeTruthy()
    expect(screen.queryByText(unavailable)).toBeNull()
  })
})


describe.each([AdConnectionsV8, AdHistoryV8, AdsV8])('広告機能全体が利用対象外', (Component) => {
  it('案内を1回だけ表示し、障害や再試行や広告設定の操作を出さない', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      return url.pathname.startsWith('/api/ad-') ? failure(403, 'FEATURE_DISABLED') : ok(url)
    })
    const { container } = render(<Component />)
    await screen.findByText(unavailable)
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull())
    expect(screen.getAllByText(unavailable)).toHaveLength(1)
    expect(container.querySelector('[data-list-state="error"]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'もう一度読み込む' })).toBeNull()
    expect(screen.queryByRole('button', { name: '費用を手で入れる' })).toBeNull()
    expect(featureEvent).not.toHaveBeenCalled()
  })
})
