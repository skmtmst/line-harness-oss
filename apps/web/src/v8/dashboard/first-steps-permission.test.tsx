// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StaffMember } from '@line-crm/shared'
import { forgetStaffIdentity, rememberStaffIdentity } from '@/lib/staff-identity-state'
import { buildStepsFromApi, type StyleSetupProgress } from '@/v8/settings/getting-started/steps'
import { FirstStepsCard, summarizeFirstSteps } from './first-steps'

function standardSteps() {
  return buildStepsFromApi([
    { key: 'accounts', state: 'todo', href: '/accounts', reason: null },
    { key: 'featureSet', state: 'done', href: '/settings?tab=features', reason: null },
    { key: 'attributes', state: 'done', href: '/tags?tab=tags', reason: null },
    { key: 'friendAdd', state: 'todo', href: '/friend-add-settings', reason: null },
    { key: 'scenario', state: 'todo', href: '/scenarios', reason: null },
    { key: 'firstMessage', state: 'todo', href: '/', reason: null },
  ])
}

function setIdentity(overrides: Partial<StaffMember>) {
  rememberStaffIdentity({
    id: 'staff-1',
    name: '担当者',
    email: 'staff@example.invalid',
    role: 'staff',
    readOnly: false,
    accountScope: 'all',
    permissionKeys: [],
    permissionViewKeys: [],
    ...overrides,
  } as StaffMember)
}

function rowByLabel(label: string): HTMLElement {
  const item = screen.getAllByRole('listitem').find((el) => el.textContent?.includes(label))
  if (!item) throw new Error(`Row not found: ${label}`)
  return item
}

function expectLocked(row: HTMLElement, buttonName: string, expectedReason: string) {
  expect(within(row).queryByRole('link')).toBeNull()
  const button = within(row).getByRole('button', { name: buttonName })
  expect(button.getAttribute('aria-disabled')).toBe('true')
  expect(button.hasAttribute('disabled')).toBe(false)
  expect(button.hasAttribute('href')).toBe(false)
  const reasonId = button.getAttribute('aria-describedby')
  expect(reasonId).toBeTruthy()
  expect(document.getElementById(reasonId!)?.textContent).toBe(expectedReason)
  return button
}

describe('はじめにやることカードの権限別導線', () => {
  beforeEach(() => {
    forgetStaffIdentity()
  })

  afterEach(() => {
    cleanup()
    forgetStaffIdentity()
  })

  it('担当者にはレシピ・アカウント・営業時間を灰色＋理由で止め、権限のある段だけ開けて次候補にする', () => {
    setIdentity({ role: 'staff', permissionKeys: ['/tags', '/friend-add-settings', '/chats'] })
    const startAt = vi.fn()
    const summary = summarizeFirstSteps(standardSteps(), 'standard', { style: 'standard', steps: { hours: { complete: true } } })
    render(
      <FirstStepsCard
        summary={summary}
        folded={false}
        onToggle={() => {}}
        role="staff"
        guide={{ phase: 'idle', stepKey: null, procedureIndex: 1, anchor: null, pausedAnchor: null, start: vi.fn(), pause: vi.fn(), resume: vi.fn(), reset: vi.fn(), advanceProcedure: vi.fn(), startAt }}
      />,
    )

    const recipeBtn = expectLocked(rowByLabel('シナリオを作る'), '開く', 'この操作はオーナーか管理者だけができます。')
    fireEvent.click(recipeBtn)
    expect(startAt).not.toHaveBeenCalled()

    const accountRow = rowByLabel('LINEアカウントをつなぐ')
    expectLocked(accountRow, '開く', 'この操作はオーナーか管理者だけができます。')
    expect(accountRow.hasAttribute('data-next')).toBe(false)

    expectLocked(rowByLabel('営業時間を決める'), '開く', 'この操作はオーナーか管理者だけができます。')

    const friendAddRow = rowByLabel('友だち追加時の配信を作る')
    expect(friendAddRow.hasAttribute('data-next')).toBe(true)
    const friendAddLink = within(friendAddRow).getByRole('link', { name: '友だち追加時の配信を作るを開く' })
    expect(friendAddLink.getAttribute('href')).toBe('/friend-add-settings')
    fireEvent.click(friendAddLink)
    expect(startAt).toHaveBeenCalledWith('friendAdd')
  })

  it('全社管理者にはレシピとアカウントの導線をリンクで出し、店舗限定の管理者にはアカウントだけ統括管理者理由で止める', () => {
    const summary = summarizeFirstSteps(standardSteps(), 'standard')
    setIdentity({ role: 'admin', accountScope: 'all' })
    const view = render(<FirstStepsCard summary={summary} folded={false} onToggle={() => {}} role="admin" />)
    expect(within(rowByLabel('シナリオを作る')).getByRole('link').getAttribute('href')).toBe('/recipes')
    expect(within(rowByLabel('LINEアカウントをつなぐ')).getByRole('link').getAttribute('href')).toBe('/accounts')

    setIdentity({ role: 'admin', accountScope: 'accounts' })
    view.rerender(<FirstStepsCard summary={summary} folded={false} onToggle={() => {}} role="admin" />)
    expectLocked(rowByLabel('LINEアカウントをつなぐ'), '開く', 'この操作は統括の管理者だけができます。')
    expect(within(rowByLabel('シナリオを作る')).getByRole('link').getAttribute('href')).toBe('/recipes')
  })

  it('飲食スタイルの担当者には権限のない店舗設定を機能権限理由で、リッチメニューと営業時間を管理者理由で止める', () => {
    setIdentity({ role: 'staff', permissionKeys: ['/tags', '/restaurant-test/tables'] })
    const progress: StyleSetupProgress = {
      style: 'restaurant',
      steps: {
        richMenu: { complete: false },
        attributes: { complete: false },
        hours: { complete: false },
        friendAdd: { complete: false },
        scenario: { complete: false },
        followup: { complete: false },
      },
    }
    const summary = summarizeFirstSteps(standardSteps(), 'restaurant', progress)
    render(<FirstStepsCard summary={summary} folded={false} onToggle={() => {}} role="staff" />)

    expectLocked(rowByLabel('リッチメニューを選ぶ'), '開く', 'この操作はオーナーか管理者だけができます。')
    expectLocked(rowByLabel('営業時間を設定する'), '開く', 'この操作はオーナーか管理者だけができます。')
    expectLocked(rowByLabel('コースとメニューを登録する'), '開く', 'この機能を変える権限がありません。オーナーか管理者に頼んでください。')
    expectLocked(rowByLabel('予約枠と在庫を設定する'), '開く', 'この機能を変える権限がありません。オーナーか管理者に頼んでください。')
    expectLocked(rowByLabel('LINE来店フォローを確認する'), '開く', 'この機能を変える権限がありません。オーナーか管理者に頼んでください。')
    expect(within(rowByLabel('卓と席を登録する')).getByRole('link').getAttribute('href')).toBe('/restaurant-test/tables')
  })

  it('閲覧のみでは全段を閲覧のみの理由で止める', () => {
    setIdentity({ role: 'viewer', readOnly: true })
    const summary = summarizeFirstSteps(standardSteps(), 'standard')
    render(<FirstStepsCard summary={summary} folded={false} onToggle={() => {}} readOnly role="viewer" />)
    expectLocked(rowByLabel('シナリオを作る'), '開く', '閲覧のみのため変更できません。オーナーか管理者に頼んでください。')
    expectLocked(rowByLabel('LINEアカウントをつなぐ'), '開く', '閲覧のみのため変更できません。オーナーか管理者に頼んでください。')
  })
})
