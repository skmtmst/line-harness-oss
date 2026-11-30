// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '@/lib/api'
import PhotoSafetyQueue from './safety-queue'
import { SAFETY_PERMISSION_REASON } from './safety-drawer'

vi.mock('@/lib/api', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { ...actual.api, nenMembers: {
    ...actual.api.nenMembers, photoSafetyQueue: vi.fn(), photoSafetyHistory: vi.fn(),
  }, staff: { ...actual.api.staff, list: vi.fn().mockResolvedValue({ success: true, data: [] }) } } }
})

const queue = vi.mocked(api.nenMembers.photoSafetyQueue)
const history = vi.mocked(api.nenMembers.photoSafetyHistory)

beforeEach(() => {
  vi.clearAllMocks()
  queue.mockResolvedValue({ success: true, data: [
    { id: 'photo-1', status: 'ready', revision: 3, petName: 'ポチ' },
    { id: 'photo-2', status: 'missing', revision: 0, petName: 'タマ' },
  ] })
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
    queue.mockResolvedValue({ success: true, data: [] })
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
