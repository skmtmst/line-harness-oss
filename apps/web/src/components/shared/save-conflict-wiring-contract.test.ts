// @vitest-environment happy-dom
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SaveConflictBand,
  SaveConflictCompareDialog,
  isSaveConflict,
  saveConflictTitle,
  useSaveConflict,
} from './save-conflict'

afterEach(cleanup)

describe('保存競合（409）の共通帯・比較窓・再読込契約', () => {
  it('409検知から帯の表示・比較ダイアログの開閉・最新再読込まで共通部品で完結する', async () => {
    const fetchLatest = vi.fn(async () => ({ title: '相手の変更後タイトル' }))
    const reload = vi.fn(async () => {})

    function Probe() {
      const conflict = useSaveConflict({ fetchLatest, reload })
      return React.createElement('div', null,
        React.createElement('button', {
          type: 'button',
          onClick: () => conflict.mark('2026-10-07T05:02:00Z'),
        }, '競合を発生させる'),
        conflict.conflict ? React.createElement(SaveConflictBand, {
          title: saveConflictTitle(conflict.conflict.updatedAt, 'リマインダ', '予約前日のご案内'),
          compareBusy: conflict.compareBusy,
          onCompare: conflict.compare,
          onReload: conflict.reloadLatest,
        }) : null,
        React.createElement(SaveConflictCompareDialog, {
          open: conflict.compareOpen,
          title: '最新の変更との違い',
          lines: conflict.latest ? [{ text: `タイトル：${conflict.latest.title}`, kind: 'change' }] : null,
          error: conflict.compareError,
          onClose: conflict.closeCompare,
          onReload: conflict.reloadLatest,
        }),
      )
    }

    expect(isSaveConflict({ status: 409 })).toBe(true)
    expect(isSaveConflict({ status: 500 })).toBe(false)

    render(React.createElement(Probe))
    fireEvent.click(screen.getByRole('button', { name: '競合を発生させる' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('リマインダ「予約前日のご案内」')

    fireEvent.click(screen.getByRole('button', { name: /違いを比べる/ }))
    await waitFor(() => expect(fetchLatest).toHaveBeenCalledTimes(1))
    expect(await screen.findByText(/相手の変更後タイトル/)).toBeTruthy()

    const reloadBtns = screen.getAllByRole('button', { name: /最新を読み込んで続ける/ })
    fireEvent.click(reloadBtns[0])
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })
})
