import { describe, expect, it } from 'vitest'
import { stepActionLockKind, stepHrefLockKind, type StepAccessIdentity } from './step-access'

const staffBase: NonNullable<StepAccessIdentity> = {
  role: 'staff',
  accountScope: 'all',
  readOnly: false,
  permissionKeys: ['/tags'],
  permissionViewKeys: [],
}

describe('はじめの設定・はじめにやることの導線権限判定', () => {
  it('担当者には管理者専用の行き先を manager で止める', () => {
    for (const href of [
      '/recipes',
      '/recipes/clone',
      '/accounts',
      '/?guide=richMenu',
      '/settings/google-hours',
      '/restaurant-test/google?tab=hours',
    ]) {
      expect(stepHrefLockKind(href, 'staff', staffBase), href).toBe('manager')
    }
  })

  it('店舗限定の管理者にはアカウント管理を tenantWide で止め、レシピは許可する', () => {
    const scopedAdmin: NonNullable<StepAccessIdentity> = {
      role: 'admin',
      accountScope: 'accounts',
      readOnly: false,
    }
    expect(stepHrefLockKind('/accounts', 'admin', scopedAdmin)).toBe('tenantWide')
    expect(stepHrefLockKind('/recipes', 'admin', scopedAdmin)).toBeNull()
    expect(stepHrefLockKind('/settings/google-hours', 'admin', scopedAdmin)).toBeNull()
  })

  it('担当者に編集権限がない機能画面を feature で止め、編集権限がある画面だけ許可する', () => {
    for (const href of [
      '/scenarios',
      '/friend-add-settings',
      '/restaurant-test/tables',
      '/restaurant-test/menu',
      '/restaurant-test/inventory',
      '/restaurant-test/line-followup',
      '/events',
      '/booking/menus',
      '/booking/menus?tab=staff',
      '/booking/menus?tab=hours',
      '/ec-commerce',
    ]) {
      expect(stepHrefLockKind(href, 'staff', staffBase), href).toBe('feature')
    }

    const withPerms: NonNullable<StepAccessIdentity> = {
      ...staffBase,
      permissionKeys: ['/scenarios', '/restaurant-test/tables'],
      permissionViewKeys: ['/friend-add-settings'],
    }
    expect(stepHrefLockKind('/scenarios', 'staff', withPerms)).toBeNull()
    expect(stepHrefLockKind('/restaurant-test/tables', 'staff', withPerms)).toBeNull()
    expect(stepHrefLockKind('/friend-add-settings', 'staff', withPerms)).toBe('feature')
    expect(stepHrefLockKind('/recipes', 'staff', withPerms)).toBe('manager')
  })

  it('閲覧のみは viewer、全社管理者・オーナーは制限なし、未確認は null を返す', () => {
    expect(stepHrefLockKind('/recipes', 'viewer', { ...staffBase, role: 'viewer', readOnly: true })).toBe('viewer')
    expect(stepHrefLockKind('/accounts', 'admin', { role: 'admin', accountScope: 'all', readOnly: false })).toBeNull()
    expect(stepHrefLockKind('/recipes', 'owner', { role: 'owner', accountScope: 'all', readOnly: false })).toBeNull()
    expect(stepHrefLockKind('/recipes', null, null)).toBeNull()
    expect(stepActionLockKind({ key: 'accounts', state: 'forbidden', href: null }, 'staff', staffBase)).toBe('manager')
  })
})
