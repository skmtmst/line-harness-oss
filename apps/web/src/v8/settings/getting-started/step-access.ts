import { effectiveStaffEditKeys, hasStaffAccess, type StaffMember } from '@line-crm/shared'
import type { PermissionLockKind } from '@/components/shared/permission-lock'
import { MENU_SECTIONS, menuOwnerForScreen, type MenuItem } from '@/lib/menu'
import { canEditFeature } from '@/lib/staff-capability'
import { readStaffIdentity } from '@/lib/staff-identity-state'
import { canAdministerRole, canManageRole } from '@/lib/staff-role'
import type { StepState } from './steps'

export type StepActionLockKind = Extract<PermissionLockKind, 'viewer' | 'manager' | 'tenantWide' | 'feature'>

export type StepAccessIdentity = Pick<
  StaffMember,
  'role' | 'accountScope' | 'hqRole' | 'readOnly' | 'roleBundle' | 'permissionKeys' | 'permissionViewKeys'
> | null | undefined

const MENU_ITEMS = MENU_SECTIONS.flatMap((section) => section.items)

function parseStepHref(href: string): { pathname: string; search: string; params: URLSearchParams } {
  const withoutHash = href.split('#')[0] ?? ''
  const [pathname = '/', search = ''] = withoutHash.split('?')
  return { pathname: pathname || '/', search, params: new URLSearchParams(search) }
}

function menuItemsForStepPath(pathname: string, search: string): MenuItem[] {
  let path = pathname
  while (path !== '/') {
    const owners = menuOwnerForScreen(path, path === pathname ? search : '')
    const declared = owners?.flatMap((id) => MENU_ITEMS.filter((item) => item.id === id))
    if (declared?.length) return declared
    path = path.slice(0, path.lastIndexOf('/')) || '/'
  }
  let found: MenuItem | null = null
  for (const item of MENU_ITEMS) {
    const hit = item.href === '/' ? pathname === '/' : pathname === item.href || pathname.startsWith(`${item.href}/`)
    if (hit && (!found || item.href.length > found.href.length)) found = item
  }
  return found ? [found] : []
}

function isManagerAccess(role: string | null, identity: StepAccessIdentity): boolean {
  if (role === 'owner' || role === 'admin') return true
  if (identity) {
    return role === 'staff' && identity.role === 'staff' && identity.hqRole === 'operator'
      && !identity.readOnly && identity.roleBundle !== 'view_only'
  }
  return canManageRole(role)
}

function hasFeatureEditAccess(key: string, role: string | null, identity: StepAccessIdentity): boolean {
  if (!role) return false
  if (isManagerAccess(role, identity)) return key !== 'administrator'
  if (identity) {
    if (identity.role !== role || identity.readOnly || identity.roleBundle === 'view_only') return false
    return hasStaffAccess({
      role: identity.role,
      hqRole: identity.hqRole,
      permissionKeys: effectiveStaffEditKeys(identity.permissionKeys ?? []),
      viewPermissionKeys: identity.permissionViewKeys,
      readOnly: false,
    }, key, false)
  }
  return canEditFeature(key, role)
}

/**
 * はじめの設定・はじめにやることの行き先が、現在の役割・所属・機能権限で開いて操作できるかを判定する。
 * 入口の権限門（ViewPermissionGate）と設定画面の管理者制限に合わせ、権限不足は隠さず灰色＋理由で止める。
 */
export function stepHrefLockKind(
  href: string | null | undefined,
  role: string | null,
  identity?: StepAccessIdentity,
): StepActionLockKind | null {
  if (!role) return null
  if (role === 'viewer') return 'viewer'
  if (!href) return null

  const effectiveIdentity = identity !== undefined ? identity : readStaffIdentity()
  const manager = isManagerAccess(role, effectiveIdentity)
  const { pathname, search, params } = parseStepHref(href)

  if (pathname === '/recipes' || pathname.startsWith('/recipes/')) {
    return manager ? null : 'manager'
  }
  if (pathname === '/accounts' || pathname.startsWith('/accounts/')) {
    if (effectiveIdentity?.accountScope === 'accounts') return 'tenantWide'
    return manager ? null : 'manager'
  }
  if (pathname === '/' && params.get('guide') === 'richMenu') {
    return manager ? null : 'manager'
  }
  if (pathname === '/settings/google-hours' || (pathname === '/restaurant-test/google' && params.get('tab') === 'hours')) {
    return manager ? null : 'manager'
  }
  if (pathname === '/staff' || pathname.startsWith('/staff/')) {
    return canAdministerRole(role) ? null : 'manager'
  }
  if (role === 'staff' && !manager) {
    const items = menuItemsForStepPath(pathname, search)
    if (items.length > 0) {
      const allowed = items.some((item) => {
        if (item.required) return true
        const key = item.permissionKey ?? item.href
        return hasFeatureEditAccess(key, role, effectiveIdentity)
      })
      if (!allowed) return 'feature'
    }
  }
  return null
}

/** 1段の権限不足の種別を返す。押せる段・権限未確認は null。 */
export function stepActionLockKind(
  step: { key: string; state: StepState; href?: string | null },
  role: string | null,
  identity?: StepAccessIdentity,
): StepActionLockKind | null {
  if (!role) return null
  if (role === 'viewer') return 'viewer'
  const byHref = stepHrefLockKind(step.href, role, identity)
  if (byHref) return byHref
  if (step.state !== 'forbidden') return null
  const effectiveIdentity = identity !== undefined ? identity : readStaffIdentity()
  if (step.key === 'accounts') {
    if (effectiveIdentity?.accountScope === 'accounts') return 'tenantWide'
    if (!isManagerAccess(role, effectiveIdentity)) return 'manager'
  }
  if ((step.key === 'hours' || step.key === 'richMenu') && !isManagerAccess(role, effectiveIdentity)) {
    return 'manager'
  }
  return 'feature'
}
