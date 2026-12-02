// @vitest-environment happy-dom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://worker.test'
})

import { ApplyToTagModal } from './apply-to-tag-modal'

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('リッチメニュー適用モーダルのタグ一覧読み込み', () => {
  it.each(['error-response', 'network-error'] as const)(
    '初回のタグ取得が %s で失敗しても理由と再読込ボタンを表示し、再試行成功でタグを選んで適用できる',
    async (failureMode) => {
      let tagCalls = 0
      const applyBodies: unknown[] = []
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input))
        if (url.pathname === '/api/tags') {
          tagCalls += 1
          if (tagCalls === 1) {
            if (failureMode === 'network-error') throw new TypeError('offline')
            return json({ success: false, error: 'server_error' }, 500)
          }
          return json({ success: true, data: [{ id: 'tag-vip', name: 'VIP', color: '#16a34a' }] })
        }
        if (url.pathname === '/api/rich-menu-groups/g-1/apply-to-tag') {
          applyBodies.push(JSON.parse(String(init?.body)))
          return json({ success: true, data: { chunks: 1, total: 2 } })
        }
        return json({ success: true, data: null })
      }))

      render(<ApplyToTagModal groupId="g-1" groupName="通常メニュー" onClose={() => {}} />)

      // 既定の「全員に適用」のままでも、取得失敗の案内と再読込ボタンへ到達できる
      expect(await screen.findByText(/タグを読み込めませんでした。タグの絞り込みは使えません。/)).toBeTruthy()
      const tagRadio = screen.getByRole('radio', { name: /タグで絞り込んで適用/ }) as HTMLInputElement
      expect(tagRadio.disabled).toBe(true)
      expect(screen.queryByText('使えるタグがありません')).toBeNull()

      const retryButton = screen.getByRole('button', { name: 'もう一度読み込む' })
      fireEvent.click(retryButton)

      await waitFor(() => expect(tagCalls).toBe(2))
      await waitFor(() => expect(tagRadio.disabled).toBe(false))
      expect(screen.queryByText(/タグを読み込めませんでした/)).toBeNull()

      fireEvent.click(tagRadio)
      fireEvent.click(screen.getByRole('button', { name: '実行する' }))
      await waitFor(() => expect(applyBodies).toEqual([{ mode: 'bulk-link', tagId: 'tag-vip' }]))
      expect(await screen.findByText('✓ 完了しました')).toBeTruthy()
    },
  )

  it('タグが本当に0件のときは失敗案内にせず、使えるタグがない理由でタグ選択を無効にする', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname === '/api/tags') return json({ success: true, data: [] })
      return json({ success: true, data: null })
    }))

    render(<ApplyToTagModal groupId="g-1" groupName="通常メニュー" onClose={() => {}} />)

    expect(await screen.findByText('使えるタグがありません')).toBeTruthy()
    const tagRadio = screen.getByRole('radio', { name: /タグで絞り込んで適用/ }) as HTMLInputElement
    expect(tagRadio.disabled).toBe(true)
    expect(screen.queryByText(/タグを読み込めませんでした/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'もう一度読み込む' })).toBeNull()
  })
})
