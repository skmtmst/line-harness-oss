import {
  describeApiFailure,
  isForbidden,
  loadFailureCopy,
  loadFailureNotice,
  permissionDeniedMessage,
  withPermissionFailure,
  type PermissionScope,
} from './api-error-message'

/**
 * 本人がすでにその範囲の権限を持つ役割（オーナー・統括管理者など）である場合に、
 * 自分自身への依頼を出さずに範囲や権限の確認を促す 403 文。
 */
export const SELF_SCOPE_FORBIDDEN_MESSAGE = 'この操作の権限がありません。権限や対象範囲を確認してください。'

export interface RoleForbiddenOptions {
  /** 統括（全社）の権限を持つ管理者か。未指定のときは店舗管理者として扱う。 */
  tenantWide?: boolean
}

/**
 * 画面が把握している本人の実効役割（`useStaffRole` など）と、Worker の必要権限（`scope`）から
 * 403 の案内文を選ぶ。
 *
 * - `staff`・`viewer`・未確認（`null`/`undefined`）では共通の文（`permissionDeniedMessage(scope)`）をそのまま返す。
 * - `ops`（運営専用）は店舗・統括の役割に関わらず「運営に頼んでください。」を保つ。
 * - `owner` は `store` / `owner` / `hq` のいずれでも自分への依頼にせず、権限や対象範囲の確認を案内する。
 * - `admin` は `store` / `owner` では「オーナーに頼んでください。」にし、`hq` では統括権限ありなら確認案内、
 *   店舗管理者のみなら「統括の管理者に頼んでください。」にする。
 */
export function forbiddenMessageForRole(
  role: string | null | undefined,
  scope: PermissionScope = 'store',
  options?: RoleForbiddenOptions,
): string {
  if (scope === 'ops') return permissionDeniedMessage('ops')
  if (role === 'owner') return SELF_SCOPE_FORBIDDEN_MESSAGE
  if (role === 'admin') {
    if (scope === 'hq') {
      return options?.tenantWide ? SELF_SCOPE_FORBIDDEN_MESSAGE : permissionDeniedMessage('hq')
    }
    return permissionDeniedMessage('owner')
  }
  return permissionDeniedMessage(scope)
}

export function describeApiFailureForRole(
  err: unknown,
  action: string,
  role: string | null | undefined,
  scope: PermissionScope = 'store',
  options?: RoleForbiddenOptions,
): string {
  return isForbidden(err)
    ? forbiddenMessageForRole(role, scope, options)
    : describeApiFailure(err, action, { scope })
}

export function withPermissionFailureForRole(
  err: unknown,
  fallback: string,
  role: string | null | undefined,
  scope: PermissionScope = 'store',
  options?: RoleForbiddenOptions,
): string {
  return isForbidden(err)
    ? forbiddenMessageForRole(role, scope, options)
    : withPermissionFailure(err, fallback, scope)
}

export function loadFailureCopyForRole(
  err: unknown,
  target: string,
  role: string | null | undefined,
  scope: PermissionScope = 'store',
  options?: RoleForbiddenOptions,
): { title: string; description: string; retryable: boolean } {
  const base = loadFailureCopy(err, target, scope)
  if (!isForbidden(err)) return base
  return { ...base, description: forbiddenMessageForRole(role, scope, options) }
}

export function loadFailureNoticeForRole(
  err: unknown,
  target: string,
  role: string | null | undefined,
  scope: PermissionScope = 'store',
  options?: RoleForbiddenOptions,
): string {
  if (!isForbidden(err)) return loadFailureNotice(err, target, scope)
  const view = loadFailureCopyForRole(err, target, role, scope, options)
  return `${view.title}。${view.description}`
}
