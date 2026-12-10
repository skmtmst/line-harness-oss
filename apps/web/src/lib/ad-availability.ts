import { ApiError } from '@/lib/api'

/** 任意の広告取得だけに使う。権限不足や通信障害を未設定にはしない。 */
export function isAdFeatureUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && error.code === 'FEATURE_DISABLED'
}

export const AD_UNAVAILABLE_TITLE = '未設定・広告連携は利用対象外です'
export const AD_UNAVAILABLE_DESCRIPTION = 'このアカウントでは広告連携を利用できません。利用するには、管理者に広告連携の利用設定と閲覧権限を確認してください。友だち追加URLはこのまま使えます。'
export const AD_OPTIONAL_READ = { suppressFeatureDisabledEvent: true } as const
