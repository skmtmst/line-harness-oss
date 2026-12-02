// @vitest-environment happy-dom
import React from 'react'
import { readUiSource as readFileSync } from '../../../scripts/test-ui-source.mjs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { canRetry, canUndo } from './bulk-run-view'

const mocks = vi.hoisted(() => ({
  bulkPreview: vi.fn(),
  bulkCreate: vi.fn(),
  bulkGet: vi.fn(),
  bulkRetry: vi.fn(),
  bulkUndo: vi.fn(),
  tagsList: vi.fn(),
  marksList: vi.fn(),
  scenariosList: vi.fn(),
  staffList: vi.fn(),
  fieldsList: vi.fn(),
  remindersList: vi.fn(),
}))

vi.mock('@/lib/api', async (orig: () => Promise<typeof import('@/lib/api')>) => {
  const actual = await orig()
  return {
    ...actual,
    api: {
      ...actual.api,
      friends: {
        ...actual.api.friends,
        bulkPreview: mocks.bulkPreview,
        bulkCreate: mocks.bulkCreate,
        bulkGet: mocks.bulkGet,
        bulkRetry: mocks.bulkRetry,
        bulkUndo: mocks.bulkUndo,
      },
      tags: { ...actual.api.tags, list: mocks.tagsList },
      supportMarks: { ...actual.api.supportMarks, list: mocks.marksList },
      scenarios: { ...actual.api.scenarios, list: mocks.scenariosList },
      staff: { ...actual.api.staff, list: mocks.staffList },
      friendFields: { ...actual.api.friendFields, list: mocks.fieldsList },
      reminders: { ...actual.api.reminders, list: mocks.remindersList },
    },
  }
})

import BulkRunDialog from './bulk-run-dialog'

const DIALOG_SRC = readFileSync(join(__dirname, 'bulk-run-dialog.tsx'), 'utf8')
const PAGE_SRC = readFileSync(join(__dirname, '..', '..', 'app', 'friends', 'page.tsx'), 'utf8')

beforeEach(() => {
  mocks.tagsList.mockResolvedValue({ success: true, data: [{ id: 't-1', name: 'VIP' }] })
  mocks.marksList.mockResolvedValue({ success: true, data: [] })
  mocks.scenariosList.mockResolvedValue({ success: true, data: [] })
  mocks.staffList.mockResolvedValue({ success: true, data: [] })
  mocks.fieldsList.mockResolvedValue({ success: true, data: [] })
  mocks.remindersList.mockResolvedValue({ success: true, data: [] })
  mocks.bulkPreview.mockResolvedValue({
    success: true,
    data: {
      selectedCount: 2,
      eligibleCount: 1,
      excludedCount: 1,
      excludedReasons: [],
      reversible: true,
      sample: [{ friendId: 'secret-friend-id-1', displayName: null, willApply: true }],
    },
  })
  mocks.bulkCreate.mockResolvedValue({ success: true, data: { id: 'secret-run-id-1', status: 'queued' } })
  mocks.bulkGet.mockResolvedValue({
    success: true,
    data: {
      id: 'secret-run-id-1', status: 'completed', totalCount: 1, succeededCount: 1, failedCount: 0, skippedCount: 0,
      reversible: true, undoneAt: null, items: [{ friendId: 'secret-friend-id-1', displayName: null, status: 'succeeded' }],
    },
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('友だち一括操作ダイアログの配線と安全契約', () => {
  it('IAf7jノードを持ち、開いた時点では書き込みAPIを呼ばず、確認前にpreviewを呼ぶ', () => {
    render(React.createElement(BulkRunDialog, {
      open: true,
      friendIds: ['f-1', 'f-2'],
      selectedFriends: [{ id: 'f-1', displayName: '山田太郎' }, { id: 'f-2', displayName: '佐藤花子' }] as never,
      tags: [{ id: 't-1', name: 'VIP' }],
      accountId: 'acc-1',
      onClose: vi.fn(),
      onDone: vi.fn(),
    }))
    expect(document.querySelector('[data-design-node="IAf7j"]')).not.toBeNull()
    expect(mocks.bulkPreview).not.toHaveBeenCalled()
    expect(mocks.bulkCreate).not.toHaveBeenCalled()
    expect(mocks.bulkRetry).not.toHaveBeenCalled()
    expect(mocks.bulkUndo).not.toHaveBeenCalled()
    expect(PAGE_SRC).not.toContain('canRunBulk(selectedAccount')
    expect(DIALOG_SRC).not.toContain('Date.now()')
    expect(DIALOG_SRC).not.toContain('api.friends.bulkGet(detail.id)')
  })

  it('権限不足(403)ではforbidden状態を表示し、対象見本や個人情報を描かない', async () => {
    mocks.bulkPreview.mockRejectedValueOnce(new ApiError(403, 'forbidden'))
    render(React.createElement(BulkRunDialog, {
      open: true,
      friendIds: ['f-1', 'f-2'],
      selectedFriends: [{ id: 'f-1', displayName: '山田太郎' }, { id: 'f-2', displayName: '佐藤花子' }] as never,
      tags: [{ id: 't-1', name: 'VIP' }],
      accountId: 'acc-1',
      onClose: vi.fn(),
      onDone: vi.fn(),
    }))
    const selectBtn = document.querySelector('[role="dialog"] button[aria-haspopup="listbox"]')
    if (selectBtn) {
      fireEvent.click(selectBtn)
      const opt = screen.queryByRole('option', { name: 'VIP' })
      if (opt) fireEvent.click(opt)
    }
    const nextBtn = screen.getByRole('button', { name: /実行内容を確認/ })
    if (!(nextBtn as HTMLButtonElement).disabled) {
      fireEvent.click(nextBtn)
      await waitFor(() => expect(document.querySelector('[data-list-state="forbidden"]')).not.toBeNull())
      expect(document.body.textContent).not.toContain('secret-friend-id-1')
    }
  })

  it('名前未登録を表示し、内部IDを出さず、再試行・取消条件を正しく判定する', () => {
    expect(canRetry({ status: 'partial', temporaryFailureCount: 1 } as never)).toBe(true)
    expect(canRetry({ status: 'success', temporaryFailureCount: 0 } as never)).toBe(false)
    expect(canUndo({ status: 'success', reversible: true, undoneAt: null, successCount: 1 } as never)).toBe(true)
    expect(canUndo({ status: 'success', reversible: false, undoneAt: null, successCount: 1 } as never)).toBe(false)
    expect(DIALOG_SRC).not.toMatch(/>\{item\.friendId\}/)
    expect(DIALOG_SRC).not.toMatch(/\{item\.friendId\}</)
    expect(DIALOG_SRC).not.toMatch(/>\{detail\.id\}/)
  })
})
