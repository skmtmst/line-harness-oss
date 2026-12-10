// @vitest-environment happy-dom
import React from 'react'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), saveUrl: vi.fn() }))
vi.mock('@/lib/api/helpers/gap1', () => ({ bookingCalendarApi: { getMenuUrl: mocks.get, saveMenuUrl: mocks.saveUrl } }))
vi.mock('@/lib/api', () => ({ fetchApi: mocks.save }))
import { MeetingModeCard, useMenuMeeting, type MeetingMode } from './meeting-mode'

function Example({ readOnly = false }: { readOnly?: boolean }) {
  const state = useMenuMeeting('account', 'menu', 'online')
  return <MeetingModeCard state={state} readOnly={readOnly} />
}
afterEach(() => { cleanup(); vi.resetAllMocks() })

it.each([false, true])('会議 URL の取得失敗を知らせ、読み直しで復旧する（閲覧のみ: %s）', async (readOnly) => {
  mocks.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: { url: 'https://example.com/meeting', version: 1 } })
  render(<Example readOnly={readOnly} />)
  await screen.findByText('会議の URL を読み込めませんでした。')
  fireEvent.click(screen.getByRole('button', { name: '会議の URL を読み直す' }))
  if (readOnly) await screen.findByText(/https:\/\/example.com\/meeting/)
  else expect((await screen.findByLabelText('メニューの固定の URL') as HTMLInputElement).value).toBe('https://example.com/meeting')
  expect(screen.queryByText('会議の URL を読み込めませんでした。')).toBeNull()
})

it('アカウントを読み込み中は失敗や読み直しを表示しない', () => {
  function Pending() {
    const state = useMenuMeeting(null, 'menu', 'online')
    return <MeetingModeCard state={state} readOnly={false} />
  }
  render(<Pending />)
  expect(screen.getByText('会議の URL を読み込んでいます。')).toBeTruthy()
  expect(screen.queryByText('会議の URL を読み込めませんでした。')).toBeNull()
  expect(screen.queryByRole('button', { name: '会議の URL を読み直す' })).toBeNull()
  expect(mocks.get).not.toHaveBeenCalled()
})

function EditSavedMeeting({ mode }: { mode: MeetingMode }) {
  // 編集画面と同じく、一覧APIから受け取った会い方を初期値にする。
  const state = useMenuMeeting('account', 'menu', mode)
  return <><MeetingModeCard state={state} readOnly={false} />
    <button onClick={() => { void state.save('menu', 2) }}>会い方を保存</button></>
}

it.each([
  ['online', 'オンライン'],
  ['customer_choice', 'お客さまが選ぶ'],
] as const)('保存した会い方 %s で編集を開き、対面へ戻して保存できる', async (mode, label) => {
  mocks.get.mockResolvedValue({ data: { url: null, version: 0 } })
  mocks.save.mockResolvedValue({ success: true, data: { version: 3 } })
  render(<EditSavedMeeting mode={mode} />)
  expect((screen.getByRole('radio', { name: new RegExp('^' + label) }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: /^対面/ }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '会い方を保存' })) })
  expect(mocks.save).not.toHaveBeenCalled()
  expect((screen.getByRole('radio', { name: /^対面/ }) as HTMLInputElement).checked).toBe(true)
})


it('会い方を本体へ保存したあとは二重送信せず、固定URLを従来の版付きで保存する', async () => {
  mocks.get.mockResolvedValue({ data: { url: null, version: 5 } })
  mocks.saveUrl.mockResolvedValue({ data: { url: 'https://example.com/new', version: 6 } })
  const { result } = renderHook(() => useMenuMeeting('account', 'menu', 'customer_choice'))
  await vi.waitFor(() => expect(result.current.urlStatus).toBe('ready'))
  act(() => {
    result.current.setMode('online')
    result.current.setUrl({ value: 'https://example.com/new', saved: '', version: 5 })
  })
  expect(result.current.dirty).toBe(true)
  await act(async () => { expect(await result.current.save('menu', 2)).toBe(2) })
  expect(mocks.save).not.toHaveBeenCalled()
  expect(mocks.saveUrl).toHaveBeenCalledWith('account', 'menu', 'https://example.com/new', 5)
  expect(result.current.dirty).toBe(false)
})
