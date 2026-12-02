import { ApiError } from '@/lib/api'
import { japaneseDetailOf } from '@/components/shared/api-error-message'
import { describeApiFailureForRole } from '@/components/shared/role-forbidden-message'

/**
 * M023/M024：課金の操作失敗の言い換え。
 *
 * Stripe への輸送失敗はサーバが 502 にして返す。画面では内部文
 * （`API error: 502`）を出さず、決済サービスの案内にする。
 * 管理画面（app/hq/billing/failure-message.ts）の写し（src/v8 から @/app は読めない）。
 */
export const BILLING_UNREACHABLE = '決済サービスにつながりませんでした。少し待って、もう一度お試しください。'

export function billingFailureMessage(
  caught: unknown,
  action: string,
  _forbidden: string,
  options?: { role?: string | null; tenantWide?: boolean },
): string {
  if (caught instanceof ApiError && caught.status === 502) return BILLING_UNREACHABLE
  return japaneseDetailOf(caught) || describeApiFailureForRole(caught, action, options?.role, 'hq', { tenantWide: options?.tenantWide })
}
