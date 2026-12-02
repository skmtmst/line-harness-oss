// @vitest-environment happy-dom
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fx = vi.hoisted(() => ({
  listAssets: vi.fn(),
  listFolders: vi.fn(),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }))
vi.mock('@/contexts/account-context', () => ({ useAccount: () => ({ selectedAccountId: 'acc-1' }) }))
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      broadcastMessageAssets: {
        ...actual.api.broadcastMessageAssets,
        list: fx.listAssets,
        folders: { ...actual.api.broadcastMessageAssets.folders, list: fx.listFolders },
      },
    },
  }
})

import { ApiError } from '@/lib/api'
import AssetTemplatesList from './asset-list'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

beforeEach(() => {
  vi.clearAllMocks()
  fx.listFolders.mockResolvedValue({ success: true, data: [] })
})

afterEach(() => {
  cleanup()
})

describe('テンプレート素材一覧の失敗案内と再読み込み制御', () => {
  it('403では権限不足の案内を表示する', async () => {
    fx.listAssets.mockRejectedValueOnce(new ApiError(403, 'forbidden'))
    render(
      <AssetTemplatesList
        kind="coupon"
        accountId="acc-1"
        tabs={null}
        canMutate
        onChanged={vi.fn()}
        query=""
        setQuery={vi.fn()}
      />,
    )
    expect(await screen.findByText(/権限がありません/)).toBeTruthy()
  })

  it('429では待ち時間を案内し、再読み込み連打で要求を1回に抑える', async () => {
    const pending = deferred<{ success: true; data: [] }>()
    fx.listAssets
      .mockRejectedValueOnce(new ApiError(429, 'rate limited', undefined, undefined, undefined, 45))
      .mockReturnValueOnce(pending.promise)

    render(
      <AssetTemplatesList
        kind="coupon"
        accountId="acc-1"
        tabs={null}
        canMutate
        onChanged={vi.fn()}
        query=""
        setQuery={vi.fn()}
      />,
    )
    expect(await screen.findByText(/45秒ほど待ってから/)).toBeTruthy()

    const retry = screen.getByRole('button', { name: 'もう一度読み込む' })
    const before = fx.listAssets.mock.calls.length
    fireEvent.click(retry)
    fireEvent.click(retry)
    expect(fx.listAssets).toHaveBeenCalledTimes(before + 1)

    await act(async () => { pending.resolve({ success: true, data: [] }) })
    expect(await screen.findByText('まだクーポンがありません')).toBeTruthy()
  })
})
