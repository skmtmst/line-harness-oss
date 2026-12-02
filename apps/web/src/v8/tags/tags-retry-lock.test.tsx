// @vitest-environment happy-dom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushListUrlState } from '@/components/shared/list-url-state'

const net = vi.hoisted(() => ({
  tags: vi.fn(),
  groups: vi.fn(),
  marks: vi.fn(),
  searches: vi.fn(),
  fields: vi.fn(),
  fieldStats: vi.fn(),
  folders: vi.fn(),
  listStats: vi.fn(),
}))

vi.mock('next/navigation', async () => (await import('@/test-utils/navigation-mock')).navigationMock())
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock('@/contexts/account-context', () => ({ useAccount: () => ({ selectedAccountId: 'acc-1' }) }))
vi.mock('@/lib/api', async (original) => {
  const actual = await original<typeof import('@/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      tags: { ...actual.api.tags, list: net.tags },
      tagGroups: { ...actual.api.tagGroups, list: net.groups },
      supportMarks: { ...actual.api.supportMarks, list: net.marks },
      savedSearches: { ...actual.api.savedSearches, list: net.searches },
      friendFields: { ...actual.api.friendFields, list: net.fields, stats: net.fieldStats },
      folders: { ...actual.api.folders, list: net.folders },
      listStats: { ...actual.api.listStats, get: net.listStats },
      scenarios: { ...actual.api.scenarios, list: async () => ({ success: true, data: [] }) },
    },
  }
})

import { ApiError } from '@/lib/api'
import TagsTab from './tags-tab'
import MarksTab from './marks-tab'
import SearchesTab from './searches-tab'
import FieldsTab from './fields-tab'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

beforeEach(() => {
  flushListUrlState()
  window.history.replaceState(null, '', '/tags')
  net.tags.mockReset().mockResolvedValue({ success: true, data: [] })
  net.groups.mockReset().mockResolvedValue({ success: true, data: [] })
  net.marks.mockReset().mockResolvedValue({ success: true, data: [] })
  net.searches.mockReset().mockResolvedValue({ success: true, items: [], summary: { total: 0, usedInBroadcasts: 0, zeroMatches: 0, callsThisMonth: 0 } })
  net.fields.mockReset().mockResolvedValue({ success: true, data: [] })
  net.fieldStats.mockReset().mockResolvedValue({ success: true, data: { total: 0, inUse: 0, registeredFriends: 0, formLinks: 0, updatedThisMonth: 0 } })
  net.folders.mockReset().mockResolvedValue({ success: true, data: [] })
  net.listStats.mockReset().mockResolvedValue({ success: true, data: { tags: { taggedFriends: 0, assignedThisMonth: 0 }, marks: { unanswered: 0, inProgress: 0, resolved: 0, changedLast7: 0 } } })
  document.documentElement.dataset.theme = 'v8'
})

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.theme
})

describe('タグ系一覧の429案内と再読み込みの二重実行防止', () => {
  it('タグ一覧は429で待ち時間を案内し、再読み込み連打で要求を1回に抑える', async () => {
    const pending = deferred<{ success: true; data: [] }>()
    net.tags
      .mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 20))
      .mockReturnValueOnce(pending.promise)

    render(<TagsTab accountId="acc-1" canEdit narrow={false} csvOpen={false} onCsvClose={() => {}} />)
    await screen.findByText(/20秒ほど待ってから/)

    const retry = screen.getByRole('button', { name: 'もう一度読み込む' })
    const before = net.tags.mock.calls.length
    fireEvent.click(retry)
    fireEvent.click(retry)
    expect(net.tags).toHaveBeenCalledTimes(before + 1)

    await act(async () => { pending.resolve({ success: true, data: [] }) })
    await waitFor(() => expect(screen.getByText('まだタグがありません')).toBeTruthy())
  })

  it('対応マーク一覧は429で待ち時間を案内し、再読み込み連打で要求を1回に抑える', async () => {
    const pending = deferred<{ success: true; data: [] }>()
    net.marks
      .mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 25))
      .mockReturnValueOnce(pending.promise)

    render(<MarksTab accountId="acc-1" canEdit />)
    await screen.findByText(/25秒ほど待ってから/)

    const retry = screen.getByRole('button', { name: 'もう一度読み込む' })
    const before = net.marks.mock.calls.length
    fireEvent.click(retry)
    fireEvent.click(retry)
    expect(net.marks).toHaveBeenCalledTimes(before + 1)

    await act(async () => { pending.resolve({ success: true, data: [] }) })
    await waitFor(() => expect(screen.getByText('まだ対応マークはありません')).toBeTruthy())
  })

  it('保存した検索一覧は429で待ち時間を案内し、再読み込み連打で要求を1回に抑える', async () => {
    const pending = deferred<{ success: true; items: []; summary: { total: number; usedInBroadcasts: number; zeroMatches: number; callsThisMonth: number } }>()
    net.searches
      .mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 15))
      .mockReturnValueOnce(pending.promise)

    render(<SearchesTab accountId="acc-1" canEdit />)
    await screen.findByText(/15秒ほど待ってから/)

    const retry = screen.getByRole('button', { name: 'もう一度読み込む' })
    const before = net.searches.mock.calls.length
    fireEvent.click(retry)
    fireEvent.click(retry)
    expect(net.searches).toHaveBeenCalledTimes(before + 1)

    await act(async () => { pending.resolve({ success: true, items: [], summary: { total: 0, usedInBroadcasts: 0, zeroMatches: 0, callsThisMonth: 0 } }) })
    await waitFor(() => expect(screen.getByText('まだ保存した検索はありません')).toBeTruthy())
  })

  it('友だち情報欄一覧は429で待ち時間を案内し、再読み込み連打で要求を1回に抑える', async () => {
    const pending = deferred<{ success: true; data: [] }>()
    net.fields
      .mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 40))
      .mockReturnValueOnce(pending.promise)

    render(<FieldsTab accountId="acc-1" canEdit />)
    await screen.findByText(/40秒ほど待ってから/)

    const retry = screen.getByRole('button', { name: 'もう一度読み込む' })
    const before = net.fields.mock.calls.length
    fireEvent.click(retry)
    fireEvent.click(retry)
    expect(net.fields).toHaveBeenCalledTimes(before + 1)

    await act(async () => { pending.resolve({ success: true, data: [] }) })
    await waitFor(() => expect(screen.getByText('まだ項目はありません')).toBeTruthy())
  })
})
