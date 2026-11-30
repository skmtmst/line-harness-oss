// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, type PhotoSafetyQueueItem } from '@/lib/api'
import PhotoSafetyQueue from './safety-queue'
import { SAFETY_PERMISSION_REASON } from './safety-drawer'

vi.mock('@/lib/api', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { ...actual.api, nenMembers: {
    ...actual.api.nenMembers, photoSafetyQueue: vi.fn(), photoSafetyHistory: vi.fn(),
  }, staff: { ...actual.api.staff, list: vi.fn().mockResolvedValue({ success: true, data: [] }) } } }
})

function row(patch: Partial<PhotoSafetyQueueItem>): PhotoSafetyQueueItem {
  return { id: 'photo', status: 'ready', revision: 1, checking: false, checkingAt: null, checkingBy: null, createdAt: '2026-11-30T00:00:00Z', petName: null,
    scanStatus: 'pending', scanCounts: { total: 1, clean: 0, pending: 1, blocked: 0 }, ...patch }
}

const queue = vi.mocked(api.nenMembers.photoSafetyQueue)
const history = vi.mocked(api.nenMembers.photoSafetyHistory)

beforeEach(() => {
  vi.clearAllMocks()
  queue.mockResolvedValue({ success: true, data: { items: [row({ id: 'photo-1', status: 'ready', revision: 3, petName: 'ポチ' }), row({ id: 'photo-2', status: 'missing', revision: 0, petName: 'タマ' })], limit: 100, offset: 0 } })
  history.mockResolvedValue({ success: true, data: { status: 'ready', revision: 3, reviewVersion: 1, checking: false, events: [] } })
})
afterEach(cleanup)

describe('安全確認が要る写真の入口', () => {
  it('判断できる人には枚数の帯を出し、一覧から判断の右パネルを開く', async () => {
    render(<PhotoSafetyQueue accountId="account-1" canDecide />)
    const band = await screen.findByText(/安全確認が要る写真 2枚（判断待ち 1枚）/)
    fireEvent.click(within(band.closest('[data-photo-safety-band]') as HTMLElement).getByRole('button', { name: '確認する' }))
    const list = await screen.findByRole('dialog', { name: /安全確認が要る写真/ })
    expect(within(list).getByText('ポチ')).toBeTruthy()
    fireEvent.click(within(list).getAllByRole('button', { name: '判断する' })[0])
    await screen.findByRole('dialog', { name: /安全確認の判断/ })
    expect(history).toHaveBeenCalledWith('photo-1', 'account-1')
    expect(queue).toHaveBeenCalledWith('account-1', { limit: 100, offset: 0 })
  })

  it('状態は運用の言葉で出し、まだ再確認していない写真・隔離を見分ける', async () => {
    queue.mockResolvedValue({ success: true, data: { items: [
      row({ id: 'a', status: 'missing', revision: 0, petName: 'A' }),
      row({ id: 'b', status: 'reupload', petName: 'B' }),
      row({ id: 'c', status: 'rejected', petName: 'C', scanStatus: 'quarantined' }),
      row({ id: 'd', status: 'rejected', petName: 'D', scanStatus: 'rejected' }),
      row({ id: 'e', status: 'pending', petName: 'E', checking: true }),
    ], limit: 100, offset: 0 } })
    render(<PhotoSafetyQueue accountId="account-1" canDecide />)
    expect(await screen.findByText(/安全確認が要る写真 3枚。/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '確認する' }))
    const list = await screen.findByRole('dialog', { name: /安全確認が要る写真/ })
    for (const label of ['まだ再確認していない', '出し直しが必要', '隔離した', '掲載しないと判断済み', '確認中']) expect(within(list).getByText(label)).toBeTruthy()
    expect(within(list).getAllByRole('button', { name: '履歴を見る' })).toHaveLength(2)
    // 判断済みは要対応と分けて、下の「確認が済んだ写真」にまとめる。
    const done = within(list).getByRole('region', { name: '確認が済んだ写真' })
    expect(within(done).getByText('隔離した')).toBeTruthy()
    expect(within(done).queryByText('まだ再確認していない')).toBeNull()
    expect(within(list).getByRole('region', { name: '要対応 3枚' })).toBeTruthy()
  })

  it('上限の100枚に届いたら「以上」を付ける', async () => {
    queue.mockResolvedValue({ success: true, data: { items: Array.from({ length: 100 }, (_, index) => row({ id: `p${index}`, petName: `P${index}` })), limit: 100, offset: 0 } })
    render(<PhotoSafetyQueue accountId="account-1" canDecide />)
    expect(await screen.findByText(/安全確認が要る写真 100枚以上（判断待ち 100枚以上）/)).toBeTruthy()
  })

  it('判断済みの写真だけなら帯を出さない', async () => {
    queue.mockResolvedValue({ success: true, data: { items: [row({ status: 'approved' }), row({ id: 'x', status: 'rejected', scanStatus: 'quarantined' })], limit: 100, offset: 0 } })
    const { container } = render(<PhotoSafetyQueue accountId="account-1" canDecide />)
    await waitFor(() => expect(queue).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(container.querySelector('[data-photo-safety-band]')).toBeNull()
  })

  it('判断できない人には一覧を読まず、理由と灰色のボタンを出す', async () => {
    render(<PhotoSafetyQueue accountId="account-1" canDecide={false} />)
    const button = screen.getByRole('button', { name: '安全確認の一覧を開く' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    const describedBy = (button.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
    expect(describedBy.map(id => document.getElementById(id)?.textContent).join(' ')).toContain(SAFETY_PERMISSION_REASON)
    fireEvent.click(button)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(queue).not.toHaveBeenCalled()
  })

  it('0枚なら帯を出さない', async () => {
    queue.mockResolvedValue({ success: true, data: { items: [], limit: 100, offset: 0 } })
    const { container } = render(<PhotoSafetyQueue accountId="account-1" canDecide />)
    await waitFor(() => expect(queue).toHaveBeenCalled())
    expect(container.querySelector('[data-photo-safety-band]')).toBeNull()
  })

  it('読み込みに失敗したら「無い」と見せず、読み直しを出す', async () => {
    queue.mockRejectedValueOnce(new ApiError(500, 'server'))
    render(<PhotoSafetyQueue accountId="account-1" canDecide />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('読み込めませんでした')
    fireEvent.click(within(alert).getByRole('button', { name: '読み直す' }))
    expect(await screen.findByText(/安全確認が要る写真 2枚/)).toBeTruthy()
  })
})
