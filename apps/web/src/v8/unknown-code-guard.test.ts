import { expect, it } from 'vitest'
import { formatCampaignAudience, formatCampaignTiming, deliveryTriggerLabel, statusLabel, skippedNoRetryNote } from './nen-campaigns/display'
import { knownValue } from '@/lib/known-value'
import { metricValue, bookingStatus } from './style-dashboard/adapter'
import { urgencyLabel, CANCEL_REASON_LABELS } from './restaurant/delivery/format'
import { uberConnectionPatch } from './settings/delivery/delivery-services'

it.each(['toString', 'constructor', '__proto__'])('継承名 %s を表示文として扱わない', code => {
  expect(formatCampaignTiming({ campaignKey: code, delayDays: 1, deliveryTime: '10:00' })).toBe('配信日時を確認できません')
  expect(formatCampaignAudience({ campaignKey: code, category: 'other' } as never)).toBe('配信対象を確認できません')
  expect(deliveryTriggerLabel(code)).toBe('配信の決めごと')
  expect(knownValue(statusLabel, code, '状態を確認できません')).toBe('状態を確認できません')
  expect(knownValue(skippedNoRetryNote, code, 'この記録は再送できません。')).toBe('この記録は再送できません。')
  expect(knownValue(CANCEL_REASON_LABELS, code, '取り消し理由を確認できません')).toBe('取り消し理由を確認できません')
  expect(urgencyLabel(code as never)).toBe('状態を確認できません')
  expect(metricValue({ status: code, value: null, unit: '件' } as never).reason).toBe('取れませんでした')
  expect(bookingStatus({ status: code, visited: false } as never).label).toBe('状態を確認できません')
})


it.each(['toString', 'constructor', '__proto__'])('Uberの未知の戻り値と接続状態 %s は決まった案内にする', code => {
  const connection = { status: 'connected', version: 1 } as never
  expect(uberConnectionPatch(connection, code).stateNote).toBe('Uber Eats との接続を確認できませんでした。もう一度お試しください。')
  const unknown = uberConnectionPatch({ status: code, version: 1 } as never)
  expect(unknown.status).toBe('error')
  expect(unknown.stateNote).toBe('Uber Eats の接続状態を確認できません。')
})
