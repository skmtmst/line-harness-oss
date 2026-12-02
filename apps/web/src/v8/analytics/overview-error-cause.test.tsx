// @vitest-environment happy-dom
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fx = vi.hoisted(() => ({
  funnelsList: vi.fn(),
  friendsOverview: vi.fn(),
  reactionsOverview: vi.fn(),
  routesOverview: vi.fn(),
  usageOverview: vi.fn(),
  visibility: vi.fn(),
}))

vi.mock('next/navigation', async () => (await import('@/test-utils/navigation-mock')).navigationMock())
vi.mock('@/components/shared/list-navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/shared/list-navigation')>()),
  useListNavigationRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))
vi.mock('@/components/shared/period-picker', () => ({
  default: () => null,
  PERIOD_DAYS: [7, 30, 90],
  useReportPeriod: () => ({ days: 30, setDays: vi.fn(), range: { from: '2026-10-01', to: '2026-10-30' }, customRange: null, setRange: vi.fn() }),
}))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      analytics: {
        ...actual.api.analytics,
        v6Funnels: { ...actual.api.analytics.v6Funnels, list: fx.funnelsList },
        friendsOverview: fx.friendsOverview,
        reactionsOverview: fx.reactionsOverview,
        routesOverview: fx.routesOverview,
        usageOverview: fx.usageOverview,
      },
      featureSettings: { ...actual.api.featureSettings, visibility: fx.visibility },
    },
  }
})

import { ApiError } from '@/lib/api'
import FunnelV8 from './funnel'
import FriendsV8 from './friends'
import ReactionsV8 from './reactions'
import RoutesV8 from './routes'
import UsageV8 from './usage'

beforeEach(() => {
  vi.clearAllMocks()
  fx.visibility.mockResolvedValue({ success: true, data: { features: {} } })
})

afterEach(() => {
  cleanup()
})

describe('分析各タブの429・403読み込み失敗表示', () => {
  it('ファネル一覧は429で待ち時間の案内を表示する', async () => {
    fx.funnelsList.mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 25))
    render(<FunnelV8 accountId="acc-1" canManage />)
    expect(await screen.findByText(/25秒ほど待ってから/)).toBeTruthy()
  })

  it('友だちの増減は429で待ち時間の案内を表示する', async () => {
    fx.friendsOverview.mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 30))
    render(<FriendsV8 accountId="acc-1" />)
    expect(await screen.findByText(/30秒ほど待ってから/)).toBeTruthy()
  })

  it('配信の反応は403で権限不足の案内を表示する', async () => {
    fx.reactionsOverview.mockRejectedValueOnce(new ApiError(403, 'forbidden'))
    render(<ReactionsV8 accountId="acc-1" />)
    expect(await screen.findByText('この画面を見る権限がありません')).toBeTruthy()
  })

  it('経路と成果は429で待ち時間の案内を表示する', async () => {
    fx.routesOverview.mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 40))
    render(<RoutesV8 accountId="acc-1" />)
    expect(await screen.findByText(/40秒ほど待ってから/)).toBeTruthy()
  })

  it('使われ方は429で待ち時間の案内を表示する', async () => {
    fx.usageOverview.mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 50))
    render(<UsageV8 accountId="acc-1" />)
    expect(await screen.findByText(/50秒ほど待ってから/)).toBeTruthy()
  })
})
