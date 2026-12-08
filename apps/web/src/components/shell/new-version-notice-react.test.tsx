// @vitest-environment happy-dom
/*
 * 新しい版の帯（shell/new-version-notice.tsx）。公開中の /version.json を読み、
 * 開いた時の版と違うときだけ読み込み直しを案内する。取れないときは出さない。
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NewVersionNotice, { NEW_VERSION_TEXT, VERSION_CHECK_INTERVAL_MS } from './new-version-notice'
import { UNSAVED_ACTION_EVENT } from '@/lib/unsaved-action'

const OPENED = 'a'.repeat(40)
const NEWER = 'b'.repeat(40)

let host: HTMLDivElement
let root: Root
let published: () => Promise<Response>
const fetchMock = vi.fn((url: string) => { void url; return published() })
const json = (commit: string) => async () => new Response(JSON.stringify({ git_commit: commit, version: '0.24.0', released_at: '2026-12-08T02:25:25Z' }), { status: 200 })

async function flush() {
  for (let i = 0; i < 4; i += 1) await act(async () => { await Promise.resolve() })
}
const notice = () => host.querySelector('[data-new-version-notice]')
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockClear()
  published = json(OPENED)
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('新しい版の帯', () => {
  it('公開中の版が開いた時と同じなら出さない', async () => {
    await act(async () => { root.render(<NewVersionNotice buildCommit={OPENED} />) })
    await flush()
    expect(fetchMock).toHaveBeenCalledWith('/version.json', expect.objectContaining({ cache: 'no-store' }))
    expect(notice()).toBeNull()
  })

  it('公開中の版が違えば、情報の帯と［読み込み直す］を出す', async () => {
    published = json(NEWER)
    await act(async () => { root.render(<NewVersionNotice buildCommit={OPENED} />) })
    await flush()
    expect(notice()?.getAttribute('data-tone')).toBe('info')
    expect(notice()?.textContent).toContain(NEW_VERSION_TEXT)
    expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent === '読み込み直す')).toBe(true)
  })

  it.each([
    ['取れない（通信の失敗）', async () => { throw new TypeError('Failed to fetch') }],
    ['無い（404。本文が版の形でも読まない）', async () => new Response(JSON.stringify({ git_commit: NEWER }), { status: 404 })],
    ['形が違う（unknown）', json('unknown')],
  ])('version.json が%sときは出さない', async (_label, response) => {
    published = response as () => Promise<Response>
    await act(async () => { root.render(<NewVersionNotice buildCommit={OPENED} />) })
    await flush()
    expect(notice()).toBeNull()
  })

  it('閉じた後は同じ版では出さず、さらに新しい版でまた出す', async () => {
    published = json(NEWER)
    await act(async () => { root.render(<NewVersionNotice buildCommit={OPENED} />) })
    await flush()
    act(() => { (host.querySelector('[aria-label="通知を閉じる"]') as HTMLButtonElement).click() })
    expect(notice()).toBeNull()
    await act(async () => { vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS) })
    await flush()
    expect(notice()).toBeNull()
    published = json('c'.repeat(40))
    await act(async () => { vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS) })
    await flush()
    expect(notice()).not.toBeNull()
  })

  it('タブに戻った時に読み直して、配備された版に気づく', async () => {
    await act(async () => { root.render(<NewVersionNotice buildCommit={OPENED} />) })
    await flush()
    expect(notice()).toBeNull()
    published = json(NEWER)
    act(() => setHidden(true))
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    act(() => setHidden(false))
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(notice()).not.toBeNull()
  })

  it('5分ごとに読み直す（隠れている間は読まない）', async () => {
    await act(async () => { root.render(<NewVersionNotice buildCommit={OPENED} />) })
    await flush()
    published = json(NEWER)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    await act(async () => { vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    await act(async () => { vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS) })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(notice()).not.toBeNull()
  })

  it('ビルドの版が無い（手元）ときは、最初に読めた版を開いた時の版にする', async () => {
    await act(async () => { root.render(<NewVersionNotice buildCommit="local" />) })
    await flush()
    expect(notice()).toBeNull()
    published = json(NEWER)
    await act(async () => { vi.advanceTimersByTime(VERSION_CHECK_INTERVAL_MS) })
    await flush()
    expect(notice()).not.toBeNull()
  })

  it('読み込み直しは未保存の確認を通す（入力中の画面が止めたら読み込み直さない）', async () => {
    published = json(NEWER)
    await act(async () => { root.render(<NewVersionNotice buildCommit={OPENED} />) })
    await flush()
    const held: Array<() => void> = []
    const guard = (event: Event) => { event.preventDefault(); held.push((event as CustomEvent<{ run: () => void }>).detail.run) }
    window.addEventListener(UNSAVED_ACTION_EVENT, guard)
    try {
      const reload = (Array.from(host.querySelectorAll('button')).find(b => b.textContent === '読み込み直す')) as HTMLButtonElement
      act(() => reload.click())
      expect(held).toHaveLength(1)
    } finally {
      window.removeEventListener(UNSAVED_ACTION_EVENT, guard)
    }
  })
})
