// @vitest-environment happy-dom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({
  openingHours: vi.fn(),
  reservationsDay: vi.fn(),
  customerSearch: vi.fn(),
  createReservation: vi.fn(),
}))

vi.mock('@/lib/restaurant-test-api', () => ({ restaurantTestApi: fixture }))

import { ApiError } from '@/lib/api'
import { at, reservation, snapshotOf, tables } from '../booking-kit/test-data'
import ReservationCreateDialog from './reservation-create-dialog'
import { WALK_IN_NOTE } from './walk-in'

const allOpenHours = Array.from({ length: 7 }, (_, weekday) => ({
  weekday,
  periods: [{ opensAt: '17:00', closesAt: '23:00' }],
}))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-10T12:00:00+09:00'))
  fixture.openingHours.mockResolvedValue({
    data: { storeId: 'store-1', hours: allOpenHours, version: 1, updatedBy: null, updatedAt: null },
  })
  fixture.reservationsDay.mockResolvedValue({ data: { date: '2026-10-10', reservations: [] } })
  fixture.customerSearch.mockResolvedValue({ data: [] })
  fixture.createReservation.mockResolvedValue({
    success: true,
    data: { id: 'created-1', tableId: 't2', lineNotice: { sent: true, reason: null } },
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('飲食店の共通「予約を入れる」ダイアログ', () => {
  it('空きマスから渡された日にち・時間・卓を初期値に入れ、そのまま保存できる', async () => {
    const onSaved = vi.fn()
    render(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        storeName="渋谷店"
        staffRole="owner"
        tables={tables}
        preset={{ date: '2026-10-10', time: '18:30', tableId: 't3' }}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: '予約を入れる' })
    await waitFor(() => expect((within(dialog).getByLabelText('時間') as HTMLInputElement).value).toBe('18 : 30'))
    expect(within(dialog).getByRole('button', { name: '卓' }).textContent).toContain('T3')

    fireEvent.change(within(dialog).getByLabelText('お名前'), { target: { value: '山田 太郎' } })
    fireEvent.change(within(dialog).getByLabelText('電話番号'), { target: { value: '090-1234-5678' } })

    const submit = within(dialog).getByRole('button', { name: '予約を入れる' })
    await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false))
    fireEvent.click(submit)

    await waitFor(() => {
      expect(fixture.createReservation).toHaveBeenCalledWith('account-1', {
        storeId: 'store-1',
        source: 'phone',
        customerName: '山田 太郎',
        customerPhone: '09012345678',
        lineUid: null,
        guestCount: 2,
        startsAt: '2026-10-10T09:30:00.000Z',
        endsAt: '2026-10-10T11:30:00.000Z',
        tableId: 't3',
        note: null,
        notifyLine: false,
      })
    })
    expect(onSaved).toHaveBeenCalledWith({ lineFailed: false })
  })

  it('経路で「来店（ウォークイン）」「その他」を選ぶと対応する source とメモで保存する', async () => {
    const { rerender } = render(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        staffRole="staff"
        tables={tables}
        preset={{ date: '2026-10-10', time: '19:00' }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: '予約を入れる' })
    await waitFor(() => expect(fixture.reservationsDay).toHaveBeenCalled())

    fireEvent.click(within(dialog).getByRole('button', { name: '来店（ウォークイン）' }))
    fireEvent.change(within(dialog).getByLabelText('お名前'), { target: { value: '鈴木 一郎' } })
    const submit = within(dialog).getByRole('button', { name: '予約を入れる' })
    await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false))
    fireEvent.click(submit)

    await waitFor(() => {
      expect(fixture.createReservation).toHaveBeenCalledWith(
        'account-1',
        expect.objectContaining({
          source: 'manual',
          note: WALK_IN_NOTE,
          customerName: '鈴木 一郎',
          notifyLine: false,
        }),
      )
    })

    fixture.createReservation.mockClear()
    rerender(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        staffRole="staff"
        tables={tables}
        preset={{ date: '2026-10-10', time: '19:30', route: 'other' }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    fireEvent.change(within(dialog).getByLabelText('お名前'), { target: { value: '高橋 花子' } })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '予約を入れる' }).hasAttribute('disabled')).toBe(false))
    fireEvent.click(within(dialog).getByRole('button', { name: '予約を入れる' }))

    await waitFor(() => {
      expect(fixture.createReservation).toHaveBeenCalledWith(
        'account-1',
        expect.objectContaining({
          source: 'manual',
          note: null,
          customerName: '高橋 花子',
        }),
      )
    })
  })

  it('閲覧のみの権限やロック理由がある時は主ボタンをロックし、APIを呼ばない', async () => {
    render(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        staffRole="viewer"
        tables={tables}
        preset={{ date: '2026-10-10', time: '18:00' }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: '予約を入れる' })
    fireEvent.change(within(dialog).getByLabelText('お名前'), { target: { value: '閲覧 テスト' } })
    const submit = within(dialog).getByRole('button', { name: '予約を入れる' })
    expect(submit.getAttribute('aria-disabled')).toBe('true')
    expect(submit.hasAttribute('data-permission-locked')).toBe(true)
    fireEvent.click(submit)
    expect(fixture.createReservation).not.toHaveBeenCalled()
  })

  it('必須欄の未入力や選んだ卓の定員超過では保存せず、欄に理由を表示する', async () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
    fixture.reservationsDay.mockResolvedValue({
      data: {
        date: '2026-10-10',
        reservations: [reservation('r-busy', { table_id: 't1', starts_at: at(0, 18), ends_at: at(0, 20) })],
      },
    })

    render(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        staffRole="owner"
        tables={tables}
        preset={{ date: '2026-10-10', time: '18:00', tableId: 't1' }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: '予約を入れる' })
    await waitFor(() => expect(fixture.reservationsDay).toHaveBeenCalled())
    const nameInput = within(dialog).getByLabelText('お名前')
    fireEvent.submit(nameInput.closest('form')!)

    await waitFor(() => expect(document.getElementById('rc-name-error')?.textContent).toBe('お名前を入れてください。'))
    expect(within(dialog).getByText(/選んだ卓はこの時間・人数では使えません/)).toBeTruthy()
    expect(fixture.createReservation).not.toHaveBeenCalled()
    scroll.mockRestore()
  })

  it('保存APIが失敗しても入力した名前・電話番号を残し、窓内にエラー理由を表示する', async () => {
    fixture.createReservation.mockRejectedValueOnce(new ApiError(409, 'synthetic', 'opening_hours_unconfigured'))
    const snap = snapshotOf({ reservations: [], reservationTotal: 0 })

    render(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        staffRole="owner"
        tableDefinition={{ accountId: 'account-1', snapshot: snap }}
        tables={tables}
        preset={{ date: '2026-10-10', time: '18:00' }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: '予約を入れる' })
    const nameInput = within(dialog).getByLabelText('お名前') as HTMLInputElement
    const phoneInput = within(dialog).getByLabelText('電話番号') as HTMLInputElement
    fireEvent.change(nameInput, { target: { value: '保持 確認' } })
    fireEvent.change(phoneInput, { target: { value: '080-1111-2222' } })

    const submit = within(dialog).getByRole('button', { name: '予約を入れる' })
    await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false))
    fireEvent.click(submit)

    expect(await within(dialog).findByText('営業時間が未設定のため予約できません。営業時間を確認してください。')).toBeTruthy()
    expect(nameInput.value).toBe('保持 確認')
    expect(phoneInput.value).toBe('080-1111-2222')
  })

  it('営業時間・日別予約の取得失敗時は再読み込みボタンから復帰できる', async () => {
    fixture.openingHours.mockRejectedValueOnce(new Error('network'))
    fixture.reservationsDay.mockRejectedValueOnce(new Error('network'))

    render(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        staffRole="owner"
        tables={tables}
        preset={{ date: '2026-10-10', time: '18:00' }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: '予約を入れる' })
    fireEvent.click(await within(dialog).findByRole('button', { name: '営業時間を再読み込み' }))
    fireEvent.click(await within(dialog).findByRole('button', { name: '予約を再読み込み' }))

    await waitFor(() => expect(within(dialog).queryByText('営業時間を読み込めませんでした。')).toBeNull())
    await waitFor(() => expect(within(dialog).queryByText('この日の予約を読み込めませんでした。')).toBeNull())
  })

  it('1名カウンターや最低人数のある個室の空きマスから開いた時は、その卓に収まる初期人数に合わせる', async () => {
    const customTables = [
      ...tables,
      { id: 'c1', store_id: 'store-1', code: 'C1', label: 'カウンター', seat_type: 'counter' as const, min_capacity: 1, max_capacity: 1, floor_x: 0, floor_y: 0, join_group: null, is_active: 1 },
    ]
    render(
      <ReservationCreateDialog
        open
        accountId="account-1"
        storeId="store-1"
        staffRole="owner"
        tables={customTables}
        preset={{ date: '2026-10-10', time: '17:00', tableId: 'c1' }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    )

    const dialog = await screen.findByRole('dialog', { name: '予約を入れる' })
    await waitFor(() => expect((within(dialog).getByLabelText('人数') as HTMLInputElement).value).toBe('1'))
    expect(within(dialog).getByRole('button', { name: '卓' }).textContent).toContain('C1（カウンター 1席')
    expect(within(dialog).getByRole('button', { name: '卓' }).textContent).not.toContain('この時間は選べません')
  })
})
