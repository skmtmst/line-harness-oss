// @vitest-environment happy-dom
/*
 * LINE通知の「送れなかった」KPIカードから失敗一覧タブへの導線・0件時の非リンク・
 * アカウント切替時の前集計クリアを、純粋関数と実描画の両方で確かめる。
 */
import React from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canOpenCustomerNotificationKpi, customerNotificationKpis } from '@/v8/settings/line-notifications/customer-kpis'

const fx = vi.hoisted(() => ({
  accountId: 'account-a',
  tab: 'customer',
  settings: vi.fn(),
  overview: vi.fn(),
  operatorList: vi.fn(),
  definitions: vi.fn(),
  metrics: vi.fn(),
  quota: vi.fn(),
  sendCounts: vi.fn(),
}))

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _prefetch, replace: _replace, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean; replace?: boolean }) =>
    React.createElement('a', { href, ...props }, children),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/line-notifications',
  useSearchParams: () => new URLSearchParams(fx.tab === 'failures' ? 'tab=failures' : ''),
}))
vi.mock('@/contexts/account-context', () => ({
  useAccount: () => ({ selectedAccountId: fx.accountId, loading: false }),
}))
vi.mock('@/v8/settings/line-notifications/runs-tab', () => ({
  default: ({ mode }: { mode: string }) => React.createElement('div', { 'data-testid': `runs-tab-${mode}` }, '送れなかったもの一覧'),
}))
vi.mock('@/v8/settings/line-notifications/operator-tab', () => ({ default: () => null }))
vi.mock('@/lib/staff-role', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/staff-role')>()),
  useStaffIdentity: () => null,
  useStaffRole: () => 'owner',
  canManageRole: (role: string) => role === 'owner' || role === 'admin',
}))
vi.mock('@/lib/api', () => ({
  ApiError: class ApiError extends Error {
    status: number
    constructor(status: number, message: string) { super(message); this.status = status }
  },
  fetchApi: fx.quota,
  api: {
    ecCommerce: { settings: fx.settings, overview: fx.overview, testSend: vi.fn() },
    accountSettings: { getTestRecipients: vi.fn() },
    staff: { me: vi.fn(async () => ({ success: true, data: { role: 'owner' } })) },
    lineNotifications: {
      operatorRules: { list: fx.operatorList },
      definitions: fx.definitions,
      metrics: fx.metrics,
      sendCounts: fx.sendCounts,
      updateDraft: vi.fn(),
      publishDefinition: vi.fn(),
      stopDefinition: vi.fn(),
      createDefinition: vi.fn(),
    },
  },
}))

import LineNotificationsPage from './page'

beforeEach(() => {
  vi.clearAllMocks()
  fx.accountId = 'account-a'
  fx.tab = 'customer'
  fx.operatorList.mockResolvedValue({ success: true, data: { summary: { total: 0 }, items: [] } })
  fx.settings.mockResolvedValue({ success: true, data: [] })
  fx.overview.mockResolvedValue({ success: true, data: { last24h: 20, failed: 2, byType: [] } })
  fx.metrics.mockResolvedValue({ success: true, data: { items: [] } })
  fx.sendCounts.mockResolvedValue({ success: true, data: { sentToday: 20, sentLast30d: 300, byEventType: [] } })
  fx.quota.mockResolvedValue({
    success: true,
    data: { quota: { state: 'available', total: 500, used: 10, remaining: 490, asOf: '2026-09-15T00:00:00Z' } },
  })
  fx.definitions.mockResolvedValue({ success: true, data: [] })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('管理画面 LINE通知のKPIと失敗一覧リンク', () => {
  it('送れなかった件数があるときは失敗一覧タブへのリンク先を返し、渡す先のタブが実在する', async () => {
    const failed = customerNotificationKpis({
      ready: true, sentToday: 20, sentLast30d: 300, sentBreakdown: '注文 12・発送 8', failed: 2, quota: null,
    }).find((kpi) => kpi.label === '送れなかった')!
    expect(failed.href).toBe('/line-notifications?tab=failures')
    expect(canOpenCustomerNotificationKpi(failed)).toBe(true)

    const view = render(React.createElement(LineNotificationsPage))
    const failuresTab = await screen.findByRole('tab', { name: /送れなかったもの/ })
    expect(failuresTab.getAttribute('href')).toBe('/line-notifications?tab=failures')
    view.unmount()

    fx.tab = 'failures'
    render(React.createElement(LineNotificationsPage))
    expect(await screen.findByTestId('runs-tab-failures')).toBeTruthy()
  })

  it('0件または未取得のときは押せるリンクを出さない', async () => {
    const zero = customerNotificationKpis({
      ready: true, sentToday: 0, sentLast30d: 0, sentBreakdown: '', failed: 0, quota: null,
    }).find((kpi) => kpi.label === '送れなかった')!
    expect(zero.value).toBe(0)
    expect(canOpenCustomerNotificationKpi(zero)).toBe(false)

    render(React.createElement(LineNotificationsPage))
    await screen.findByText('送れなかった')
    expect(screen.queryByRole('link', { name: '見る' })).toBeNull()
  })

  it('数えていないものを0で埋めず、取得できた実値0や上限なし・取得不能を区別する', async () => {
    const unavailable = customerNotificationKpis({
      ready: false, sentToday: null, sentLast30d: null, sentBreakdown: '', failed: null, quota: null,
    })
    expect(unavailable.every((kpi) => kpi.value === null)).toBe(true)
    expect(unavailable.some(canOpenCustomerNotificationKpi)).toBe(false)

    const ready = customerNotificationKpis({
      ready: true, sentToday: 0, sentLast30d: 0, sentBreakdown: '', failed: 0,
      quota: { state: 'available', total: 500, used: 0, remaining: 500, asOf: '2026-09-15T00:00:00Z' },
    })
    expect(ready.find((kpi) => kpi.label === '今月の送信枠')?.valueText).toBe('0 / 500')

    const quotaUnavailable = customerNotificationKpis({
      ready: true, sentToday: 3, sentLast30d: 30, sentBreakdown: '注文 3', failed: 0,
      quota: { state: 'unavailable', total: null, used: null, remaining: null, asOf: null, reason: 'LINEから送信枠を取得できませんでした' },
    }).filter((kpi) => kpi.label.startsWith('今月'))
    expect(quotaUnavailable.map((kpi) => kpi.value)).toEqual([null])
    expect(quotaUnavailable.every((kpi) => kpi.note === 'LINEから送信枠を取得できませんでした')).toBe(true)

    const unlimited = customerNotificationKpis({
      ready: true, sentToday: 3, sentLast30d: 30, sentBreakdown: '注文 3', failed: 0,
      quota: { state: 'unlimited', total: null, used: 123, remaining: null, asOf: '2026-09-15T00:00:00Z' },
    })
    expect(unlimited.find((kpi) => kpi.label === '今月の送信枠')?.value).toBe('上限なし')

    fx.sendCounts.mockResolvedValue({ success: false, error: 'unavailable' })
    render(React.createElement(LineNotificationsPage))
    await waitFor(() => {
      const band = screen.getByText('送れなかった').closest('[data-shared-part="kpi-band"]')
      expect(band?.textContent).toContain('—')
    })
  })

  it('アカウント切替時に前の集計を捨て、遅れて返った古い応答を画面へ混ぜない', async () => {
    let resolveLateA!: (v: unknown) => void
    fx.sendCounts.mockImplementation((accountId?: string) => {
      if (accountId === 'account-a') return new Promise((resolve) => { resolveLateA = resolve })
      return Promise.resolve({ success: true, data: { sentToday: 2, sentLast30d: 12, byEventType: [] } })
    })
    const view = render(React.createElement(LineNotificationsPage))
    await waitFor(() => expect(fx.sendCounts).toHaveBeenCalledWith('account-a'))

    fx.accountId = 'account-b'
    view.rerender(React.createElement(LineNotificationsPage))
    await waitFor(() => expect(fx.sendCounts).toHaveBeenCalledWith('account-b'))
    await waitFor(() => expect(document.body.textContent).toContain('12'))

    await act(async () => {
      resolveLateA({ success: true, data: { sentToday: 999, sentLast30d: 8888, byEventType: [] } })
      await Promise.resolve()
    })
    expect(document.body.textContent).not.toContain('999')
    expect(document.body.textContent).not.toContain('8,888')
  })
})
