import type { CommonVarDeleteImpact } from '@line-crm/shared'
import { describe, expect, it } from 'vitest'
import { reflectionTimingText } from './impact'

function impact(status: string, over: Partial<CommonVarDeleteImpact> = {}): CommonVarDeleteImpact {
  return {
    variable: { id: 'cv-1', name: '営業時間', varKey: 'shop_hours' },
    total: 1,
    blockingTotal: 1,
    historicalTotal: 0,
    sendingFixedTotal: 0,
    unscopedFormTotal: 0,
    canDelete: false,
    byKind: {
      template: 0, broadcast: 1, scenario: 0, reminder: 0, auto_reply: 0,
      form: 0, automation: 0, friend_add: 0, common_action: 0,
    },
    items: [{
      kind: 'broadcast', kindLabel: '一斉配信', name: '10月のお知らせ', status,
      href: '/broadcasts/edit?id=b1', blocksDeletion: true, currentPreview: '',
    }],
    unavailableReferences: [],
    checkedAt: '2026-11-30T12:00:00.000+09:00',
    recommendedAction: 'review_references',
    ...over,
  }
}

describe('値を変えたときに、いつから新しい値になるかの説明', () => {
  it('予約した一斉配信は予約したときの値で送ると言う', () => {
    const text = reflectionTimingText(impact('配信予約中'))
    expect(text).toContain('配信予約中の一斉配信は、予約したときの値で送られます。')
    expect(text).not.toContain('送信を始めるときの新しい値')
  })

  it('送り始めた配信は、送り始めたときの値のまま変わらないと数で言う', () => {
    const text = reflectionTimingText(impact('配信中', { blockingTotal: 0, sendingFixedTotal: 2, items: [] }))
    expect(text).toContain('送信を始めた配信2か所は、そのときの値のまま変わりません。')
  })
})
