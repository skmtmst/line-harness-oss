'use client'

import { useEffect } from 'react'

/*
  上の帯の「開店準備 N/M」の札から、開店準備の初回ポップアップを開き直す合図
  （承認済み Pen 枠 02 (C5i3rw) の足の注記どおり。2026-11-29 オーナー決定・理人さんの形）。

  札は全画面の帯にあり、ポップアップはダッシュボードにある。帯は画面の親なので値を上へ渡せず、
  左メニューの畳む合図と同じく窓の合図でつなぐ。ダッシュボード以外で押したときは、
  「開き直す」の印を残してダッシュボードへ移り、ポップアップが出たときに印を受け取って開く。
*/

export const SETUP_CHIP_REOPEN_EVENT = 'lh:v8:setup-chip-reopen'
const PENDING_KEY = 'lh:v8:setup-chip-reopen-pending'

/** 札を押した。ダッシュボードにいれば、出ているポップアップがその場で開き直す。 */
export function requestSetupChipReopen(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SETUP_CHIP_REOPEN_EVENT))
}

/** ダッシュボードへ移ってから開き直すための印を残す（同じタブの中だけ）。 */
export function markSetupChipReopenPending(): void {
  try { window.sessionStorage.setItem(PENDING_KEY, '1') } catch { /* 保存できない端末では、移った先で札をもう一度押す */ }
}

/** 印があれば受け取って消す。 */
export function consumeSetupChipReopenPending(): boolean {
  try {
    if (window.sessionStorage.getItem(PENDING_KEY) !== '1') return false
    window.sessionStorage.removeItem(PENDING_KEY)
    return true
  } catch { return false }
}

/** ポップアップの側：札の合図（その場で押された・移る前に押された）を受け取る。 */
export function useSetupChipReopen(onReopen: () => void): void {
  useEffect(() => {
    if (consumeSetupChipReopenPending()) onReopen()
    const handle = () => onReopen()
    window.addEventListener(SETUP_CHIP_REOPEN_EVENT, handle)
    return () => window.removeEventListener(SETUP_CHIP_REOPEN_EVENT, handle)
  }, [onReopen])
}
