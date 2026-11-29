// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { firstRunPopupDismissedKey, useFirstRunPopup } from './first-run-popup'
import { markSetupChipReopenPending, requestSetupChipReopen } from '@/v8/onboarding/public/setup-chip/index'

/* 開店準備のポップアップは、閉じたあとも上の帯の札から開き直せる（2026-11-29 オーナー決定・理人さんの形）。 */
const summary = { steps: [], done: 2, total: 6 }
const options = { accountId: 'acc-1', canManage: true, summary, guidePhase: 'idle' }
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem(firstRunPopupDismissedKey('acc-1'), '1') })
afterEach(cleanup)

it('一度閉じたポップアップを、ダッシュボードで札を押すと開き直し、閉じるとまた閉じる', () => {
  const { result } = renderHook(() => useFirstRunPopup(options as never))
  expect(result.current.open).toBe(false)
  act(() => { requestSetupChipReopen() })
  expect(result.current.open).toBe(true)
  act(() => { result.current.close() })
  expect(result.current.open).toBe(false)
})

it('ほかの画面で札を押してダッシュボードへ移ったときも、開き直す（印は一度だけ使う）', () => {
  markSetupChipReopenPending()
  const first = renderHook(() => useFirstRunPopup(options as never))
  expect(first.result.current.open).toBe(true)
  first.unmount()
  const second = renderHook(() => useFirstRunPopup(options as never))
  expect(second.result.current.open).toBe(false)
})

it('ガイドの案内中・一時停止中は、札を押しても重ねて開かない', () => {
  const { result } = renderHook(() => useFirstRunPopup({ ...options, guidePhase: 'paused' } as never))
  act(() => { requestSetupChipReopen() })
  expect(result.current.open).toBe(false)
})
