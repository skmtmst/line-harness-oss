// @vitest-environment happy-dom
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifiedStaffRole } from '@/test-utils/verified-staff-role'

const fx = vi.hoisted(() => ({
  foldersList: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() },
  params: new URLSearchParams(),
  account: { selectedAccountId: 'acc-1', selectedAccount: { id: 'acc-1', name: '本店' }, accounts: [{ id: 'acc-1', name: '本店' }], loading: false },
}))

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: React.ComponentProps<'a'> & { href: string }) =>
    React.createElement('a', { href, ...props }, children),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => fx.router,
  usePathname: () => '/scenarios',
  useSearchParams: () => fx.params,
}))
vi.mock('@/contexts/account-context', () => ({ useAccount: () => fx.account }))
vi.mock('@/components/shell/page-chrome', async () => (await import('@/test-utils/page-chrome-mock')).pageChromeMock())
vi.mock('@/lib/staff-role', async (orig) => ({
  ...(await orig<typeof import('@/lib/staff-role')>()),
  useStaffRole: () => 'owner',
}))
vi.mock('@/lib/use-feature-access', () => ({ useFeatureAccess: () => true, usePermissionAccess: () => true }))
vi.mock('@/components/feature-gate', () => ({
  default: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
}))
vi.mock('@/lib/api', async (orig) => {
  const actual = await orig<typeof import('@/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      folders: { ...actual.api.folders, list: fx.foldersList },
      scenarios: {
        ...actual.api.scenarios,
        list: vi.fn().mockResolvedValue({
          success: true,
          data: [{ id: 'sc-1', name: '初回シナリオ', folderId: 'f-1', isActive: true, stepCount: 1, subscriberCount: 0, updatedAt: '2026-12-01T00:00:00Z' }],
          unfiledCount: 15,
          total: 57,
        }),
        listPage: vi.fn().mockResolvedValue({
          success: true,
          data: {
            items: [{ id: 'sc-1', name: '初回シナリオ', folderId: 'f-1', isActive: true, stepCount: 1, subscriberCount: 0, updatedAt: '2026-12-01T00:00:00Z' }],
            total: 57,
            unfiledCount: 15,
          },
        }),
      },
      broadcasts: {
        ...actual.api.broadcasts,
        list: vi.fn().mockResolvedValue({
          success: true,
          data: [{ id: 'bc-1', title: '年末案内', status: 'draft', folderId: 'f-1', updatedAt: '2026-12-01T00:00:00Z' }],
          total: 57,
          unfiledCount: 15,
        }),
        savedViews: { list: vi.fn().mockResolvedValue({ success: true, data: [] }) },
      },
      templates: {
        ...actual.api.templates,
        list: vi.fn().mockResolvedValue({
          success: true,
          data: [{ id: 'tpl-1', name: 'お礼', messageType: 'text', messageContent: '本文', folderId: 'f-1', usageCount: 0, updatedAt: '2026-12-01T00:00:00Z' }],
        }),
        listWithMeta: vi.fn().mockResolvedValue({
          success: true,
          data: {
            items: [{ id: 'tpl-1', name: 'お礼', messageType: 'text', messageContent: '本文', folderId: 'f-1', usageCount: 0, updatedAt: '2026-12-01T00:00:00Z' }],
            total: 57,
            unfiledCount: 15,
          },
        }),
      },
      commonVars: {
        ...actual.api.commonVars,
        list: vi.fn().mockResolvedValue({
          success: true,
          data: [{ id: 'cv-1', key: 'shop_name', label: '店舗名', name: '店舗名', value: '本店', folderId: 'f-1', status: 'active', updatedAt: '2026-12-01T00:00:00Z' }],
          unfiledCount: 15,
        }),
      },
      tags: { ...actual.api.tags, list: vi.fn().mockResolvedValue({ success: true, data: [] }) },
      dashboard: { ...actual.api.dashboard, overview: vi.fn().mockResolvedValue({ success: true, data: { delivery: { quotaLimit: 100, quotaUsed: 0 } } }) },
    },
  }
})

import ScenariosListV8 from '@/v8/scenarios/list'
import BroadcastsListV8 from '@/v8/broadcasts/list'
import TemplatesListV8 from '@/v8/templates/list'
import CommonVarsListV8 from '@/v8/common-vars/list'

beforeEach(() => {
  verifiedStaffRole('owner')
  fx.foldersList.mockReset().mockResolvedValue({
    success: true,
    data: [{ id: 'f-1', name: '主要フォルダ', kind: 'scenario', displayOrder: 0, itemCount: 42, accountId: 'acc-1', color: 'blue' }],
    unfiledCount: 15,
  })
})

afterEach(cleanup)

describe('フォルダ件数は現在ページの行数ではなくサーバーの itemCount / unfiledCount を使う', () => {
  it('シナリオ・一斉配信・テンプレートの各一覧は1件だけ描画してもサーバー件数42と未分類15を表示する', async () => {
    for (const [Page, rowText] of [
      [ScenariosListV8, '初回シナリオ'],
      [BroadcastsListV8, '年末案内'],
      [TemplatesListV8, 'お礼'],
    ] as const) {
      const view = render(React.createElement(Page))
      await screen.findByText(rowText)
      const aside = view.container.querySelector('aside[aria-label="フォルダ"]') as HTMLElement
      expect(aside).not.toBeNull()
      expect(aside.textContent).toContain('主要フォルダ')
      expect(aside.textContent).toContain('42')
      expect(aside.textContent).toContain('15')
      view.unmount()
    }
  })

  it('共通変数は選択中アカウントIDを渡してフォルダ一覧を取得し、サーバー件数42を表示する', async () => {
    const view = render(React.createElement(CommonVarsListV8))
    await screen.findByText('店舗名')
    await waitFor(() => expect(fx.foldersList).toHaveBeenCalledWith('common_var', 'acc-1'))
    const aside = view.container.querySelector('aside[aria-label="フォルダ"]') as HTMLElement
    expect(aside.textContent).toContain('42')
  })
})
