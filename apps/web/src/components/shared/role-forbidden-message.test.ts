import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api'
import {
  SELF_SCOPE_FORBIDDEN_MESSAGE,
  describeApiFailureForRole,
  forbiddenMessageForRole,
  loadFailureCopyForRole,
  loadFailureNoticeForRole,
  withPermissionFailureForRole,
} from './role-forbidden-message'

describe('役割と Worker 権限に応じた 403 文の出し分け', () => {
  it('store 権限の口は owner に確認案内、admin にオーナー依頼を出し、他の役割は従来のまま', () => {
    expect(forbiddenMessageForRole('owner', 'store')).toBe(SELF_SCOPE_FORBIDDEN_MESSAGE)
    expect(forbiddenMessageForRole('admin', 'store')).toBe('この操作の権限がありません。オーナーに頼んでください。')
    expect(forbiddenMessageForRole('staff', 'store')).toBe('この操作の権限がありません。オーナーか管理者に頼んでください。')
    expect(forbiddenMessageForRole('viewer', 'store')).toBe('この操作の権限がありません。オーナーか管理者に頼んでください。')
    expect(forbiddenMessageForRole(null, 'store')).toBe('この操作の権限がありません。オーナーか管理者に頼んでください。')
  })

  it('owner 専用の口は owner に確認案内、admin・staff・viewer にオーナー依頼を出す', () => {
    expect(forbiddenMessageForRole('owner', 'owner')).toBe(SELF_SCOPE_FORBIDDEN_MESSAGE)
    expect(forbiddenMessageForRole('admin', 'owner')).toBe('この操作の権限がありません。オーナーに頼んでください。')
    expect(forbiddenMessageForRole('staff', 'owner')).toBe('この操作の権限がありません。オーナーに頼んでください。')
    expect(forbiddenMessageForRole('viewer', 'owner')).toBe('この操作の権限がありません。オーナーに頼んでください。')
  })

  it('hq 権限の口は owner と統括 admin に確認案内、店舗 admin・staff・viewer に統括の管理者依頼を出す', () => {
    expect(forbiddenMessageForRole('owner', 'hq')).toBe(SELF_SCOPE_FORBIDDEN_MESSAGE)
    expect(forbiddenMessageForRole('admin', 'hq', { tenantWide: true })).toBe(SELF_SCOPE_FORBIDDEN_MESSAGE)
    expect(forbiddenMessageForRole('admin', 'hq', { tenantWide: false })).toBe('この操作の権限がありません。統括の管理者に頼んでください。')
    expect(forbiddenMessageForRole('staff', 'hq')).toBe('この操作の権限がありません。統括の管理者に頼んでください。')
    expect(forbiddenMessageForRole('viewer', 'hq')).toBe('この操作の権限がありません。統括の管理者に頼んでください。')
  })

  it('ops 専用の口は owner・admin でも運営依頼を保つ', () => {
    expect(forbiddenMessageForRole('owner', 'ops')).toBe('この操作の権限がありません。運営に頼んでください。')
    expect(forbiddenMessageForRole('admin', 'ops')).toBe('この操作の権限がありません。運営に頼んでください。')
    expect(forbiddenMessageForRole('staff', 'ops')).toBe('この操作の権限がありません。運営に頼んでください。')
  })

  it('403 以外は共通の分類・文言をそのまま返す', () => {
    const err403 = new ApiError(403, 'forbidden')
    const err429 = new ApiError(429, 'too many', undefined, undefined, undefined, 30)
    const err500 = new ApiError(500, 'server error')

    expect(describeApiFailureForRole(err403, '保存', 'owner', 'store')).toBe(SELF_SCOPE_FORBIDDEN_MESSAGE)
    expect(describeApiFailureForRole(err429, '保存', 'owner', 'store')).toContain('30秒')
    expect(describeApiFailureForRole(err500, '保存', 'owner', 'store')).toContain('保存に失敗しました')

    expect(withPermissionFailureForRole(err403, '代替文', 'admin', 'owner')).toBe('この操作の権限がありません。オーナーに頼んでください。')
    expect(withPermissionFailureForRole(err500, '代替文', 'admin', 'owner')).toBe('代替文')

    expect(loadFailureCopyForRole(err403, '通知', 'owner', 'store')).toEqual({
      title: '通知を見る権限がありません',
      description: SELF_SCOPE_FORBIDDEN_MESSAGE,
      retryable: false,
    })
    expect(loadFailureNoticeForRole(err403, '統括のアカウント情報', 'owner', 'hq'))
      .toBe(`統括のアカウント情報を見る権限がありません。${SELF_SCOPE_FORBIDDEN_MESSAGE}`)
    expect(loadFailureNoticeForRole(err429, '通知', 'owner', 'store')).toContain('30秒')
  })
})
