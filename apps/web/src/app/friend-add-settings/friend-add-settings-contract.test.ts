// @vitest-environment happy-dom
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifiedStaffRole } from '@/test-utils/verified-staff-role'

const fx = vi.hoisted(() => ({
  params: new URLSearchParams(''),
  list: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() },
  account: { selectedAccountId: 'account-a', selectedAccount: { id: 'account-a', name: '本店' }, accounts: [{ id: 'account-a', name: '本店' }], loading: false },
}))

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: React.ComponentProps<'a'> & { href: string }) =>
    React.createElement('a', { href, ...props }, children),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => fx.router,
  useSearchParams: () => fx.params,
  usePathname: () => '/friend-add-settings',
}))
vi.mock('@/contexts/account-context', () => ({ useAccount: () => fx.account }))
vi.mock('@/components/shell/page-chrome', () => ({ usePageTitle: () => {}, usePageCrumbs: () => {} }))
vi.mock('@/lib/staff-role', async (orig) => ({
  ...(await orig<typeof import('@/lib/staff-role')>()),
  useStaffRole: () => 'owner',
}))
vi.mock('@/lib/use-feature-access', () => ({ useFeatureAccess: () => true, usePermissionAccess: () => true }))
vi.mock('@/lib/api', async (orig) => {
  const actual = await orig<typeof import('@/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      tags: { ...actual.api.tags, list: vi.fn().mockResolvedValue({ success: true, data: [{ id: 't1', name: 'VIP' }] }) },
      scenarios: { ...actual.api.scenarios, list: vi.fn().mockResolvedValue({ success: true, data: [] }) },
      templates: { ...actual.api.templates, list: vi.fn().mockResolvedValue({ success: true, data: [] }) },
      entryRoutes: { ...actual.api.entryRoutes, list: vi.fn().mockResolvedValue({ success: true, data: [] }) },
      friendAddRules: {
        ...actual.api.friendAddRules,
        list: fx.list,
        conflicts: vi.fn().mockResolvedValue({ success: true, data: { rules: [], conflicts: [] } }),
      },
    },
  }
})

import FriendAddSettingsPage from './page'

beforeEach(() => {
  verifiedStaffRole('owner')
  fx.params = new URLSearchParams('')
  fx.list.mockReset().mockResolvedValue({
    success: true,
    data: {
      items: [{
        id: 'rule-shop', accountId: 'account-a', friendKind: 'first_time', name: '店頭QRの初回案内',
        folderName: '店頭', priority: 1, isFallback: false, status: 'published',
        versionId: 'v1', versionNumber: 1, versionStatus: 'published', version: 1,
        lastTestStatus: 'succeeded', lastTestedAt: null, lastTestedByStaffId: null, lastTestedByStaffName: null,
        publishedAt: '2026-12-01T00:00:00Z', matchedLast7Days: 5, routeNames: ['店頭QR'], scenarioName: null,
        definition: {
          routeIds: ['route-1'], scenarioId: null, messageType: 'text', messageText: 'ようこそ',
          timing: 'immediate', actions: [], friendCondition: '', activeFrom: null, activeUntil: null,
        },
      }],
      total: 1,
      nextCursor: null,
      folderCounts: [{ name: '店頭', count: 1 }],
      summary: { rules: 1, active: 1, recentAdds: 5, captured: 5, unknownRoute: 0, delivered: 5, failed: 0 },
      options: { routes: [], scenarios: [], tags: [{ id: 't1', name: 'VIP' }], folders: [{ name: '店頭', color: 'blue' }] },
    },
  })
})

afterEach(cleanup)

describe('友だち追加時配信の一覧と新規作成の画面配線', () => {
  it('一覧はAPIから取得し、新規作成（?view=new）と編集リンクを描画する', async () => {
    const { container } = render(React.createElement(FriendAddSettingsPage))
    await screen.findByText('店頭QRの初回案内')
    expect(fx.list).toHaveBeenCalled()
    expect(container.querySelector('a[href="/friend-add-settings?view=new"]')).not.toBeNull()
    expect(container.querySelector('a[href*="rule-shop"]')).not.toBeNull()
    expect(container.textContent).not.toContain('準備中')
  })

  it('view=new では作成画面を描画し、タグ付与など実接続済みの操作を提供する', async () => {
    fx.params = new URLSearchParams('view=new&step=actions')
    const { container } = render(React.createElement(FriendAddSettingsPage))
    const card = await screen.findByRole('region', { name: 'あわせて行うこと' })
    const addBtn = card.querySelector('button') as HTMLButtonElement
    fireEvent.click(addBtn)
    await screen.findByText('タグを付ける')
    expect(container.textContent).not.toContain('準備中')
  })
})
