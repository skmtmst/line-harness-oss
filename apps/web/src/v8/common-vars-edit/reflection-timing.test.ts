import type { CommonVarDeleteImpact } from '@line-crm/shared'
import { describe, expect, it } from 'vitest'
import { changeCounts, immediateItems, reflectionTimingText } from './impact'

function impact(status: string, over: Partial<CommonVarDeleteImpact> = {}): CommonVarDeleteImpact {
  return {
    variable: { id: 'cv-1', name: '営業時間', varKey: 'shop_hours' },
    total: 1,
    blockingTotal: 1,
    historicalTotal: 0,
    sendingFixedTotal: 0,
    reservationFixedTotal: 0,
    unscopedFormTotal: 0,
    canDelete: false,
    byKind: {
      template: 0, broadcast: 1, scenario: 0, reminder: 0, auto_reply: 0,
      form: 0, automation: 0, friend_add: 0, common_action: 0,
    },
    items: [{
      kind: 'broadcast', kindLabel: '一斉配信', name: '10月のお知らせ', status,
      href: '/broadcasts/edit?id=b1', blocksDeletion: true, fixedAtReservation: false, currentPreview: '',
    }],
    unavailableReferences: [],
    checkedAt: '2026-11-30T12:00:00.000+09:00',
    recommendedAction: 'review_references',
    ...over,
  }
}

describe('値を変えたときに、いつから新しい値になるかの説明', () => {
  it('予約して値を固定した配信は「変わる場所」から外し、予約したときの値で送ると数で言う', () => {
    const fixed = impact('配信予約中', { reservationFixedTotal: 1 })
    fixed.items = fixed.items.map((item) => ({ ...item, fixedAtReservation: true }))
    const text = reflectionTimingText(fixed)
    expect(text).toBe('予約した配信1か所は、予約したときの値で送ります。')
    expect(changeCounts(fixed).immediate).toBe(0)
    expect(immediateItems(fixed)).toEqual([])
  })

  it('固定の無い予約中の配信は、変わる場所に残す', () => {
    const text = reflectionTimingText(impact('配信予約中'))
    expect(text).toBe('変わる場所は、次に送る・実行されるときから新しい値が入ります。')
    expect(immediateItems(impact('配信予約中'))).toHaveLength(1)
  })

  it('送り始めた配信は、送り始めたときの値のまま変わらないと数で言う', () => {
    const text = reflectionTimingText(impact('配信中', { blockingTotal: 0, sendingFixedTotal: 2, items: [] }))
    expect(text).toContain('送信を始めた配信2か所は、そのときの値のまま変わりません。')
  })
})
