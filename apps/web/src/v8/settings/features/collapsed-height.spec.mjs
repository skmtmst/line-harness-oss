import { test, expect } from '@playwright/test'

const base = process.env.VISUAL_QA_BASE ?? 'http://127.0.0.1:13192'
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('ローカル確認専用です')

const INIT = {
  lh_csrf: 'visual-qa-csrf',
  lh_staff_role: 'owner',
  lh_staff_name: 'K',
  lh_staff_permissions: '[]',
  lh_staff_view_permissions: '[]',
  lh_selected_account: 'visual-qa-account',
  lh_auth_selection_cleared: '1',
  'lh:v8:first-run-popup-dismissed:visual-qa-account': '1',
}

for (const width of [1152, 1440]) {
  test(`機能設定で畳んだ組のカードが開いた組の見出し行と同じ高さにそろう ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript((entries) => {
      for (const [k, v] of entries) localStorage.setItem(k, v)
      try { sessionStorage.setItem('lh_visual_qa_capture', '1') } catch { /* ignore */ }
    }, Object.entries(INIT))

    await page.goto(`${base}/settings`, { waitUntil: 'networkidle' })
    const list = page.locator('[data-design="機能の一覧"]')
    await expect(list).toBeVisible()

    const measure = () => page.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-design="機能の一覧"] > [data-design-part="card"], #ai-features')]
      return cards.map((card) => {
        const label = card.getAttribute('aria-label') ?? ''
        const head = card.firstElementChild
        const btn = card.querySelector('button[aria-expanded]')
        const title = card.querySelector('h2')
        const actions = card.querySelector('[role="group"]')
        const cr = card.getBoundingClientRect()
        const hr = head ? head.getBoundingClientRect() : null
        const tr = title ? title.getBoundingClientRect() : null
        const ar = actions ? actions.getBoundingClientRect() : null
        return {
          label,
          expanded: btn?.getAttribute('aria-expanded') === 'true',
          cardHeight: cr.height,
          headHeight: hr ? hr.height : 0,
          titleTopOffset: tr ? tr.top - cr.top : 0,
          actionsTopOffset: ar ? ar.top - cr.top : null,
        }
      })
    })

    const initial = await measure()
    const delivery = initial.find((item) => item.label === '配信')
    expect(delivery?.expanded).toBe(true)

    const collapsed = initial.filter((item) => !item.expanded)
    expect(collapsed.length).toBeGreaterThan(0)
    for (const card of collapsed) {
      expect(Math.abs(card.cardHeight - delivery.headHeight)).toBeLessThanOrEqual(1)
      expect(Math.abs(card.cardHeight - card.headHeight)).toBeLessThanOrEqual(1)
      expect(Math.abs(card.titleTopOffset - delivery.titleTopOffset)).toBeLessThanOrEqual(1)
      expect(card.actionsTopOffset).not.toBeNull()
      expect(Math.abs(card.actionsTopOffset - delivery.actionsTopOffset)).toBeLessThanOrEqual(1)
    }

    // メインを畳んだ高さが開いた見出し行と一致する
    const mainBefore = initial.find((item) => item.label === 'メイン')
    await page.getByRole('button', { name: 'メインを畳む' }).click()
    const afterMain = (await measure()).find((item) => item.label === 'メイン')
    expect(afterMain?.expanded).toBe(false)
    expect(Math.abs(afterMain.cardHeight - mainBefore.headHeight)).toBeLessThanOrEqual(1)

    // AI の機能を畳んだ高さが開いた見出し行と一致する
    const aiBefore = initial.find((item) => item.label === 'AI の機能')
    await page.getByRole('button', { name: 'AI の機能を畳む' }).click()
    const afterAi = (await measure()).find((item) => item.label === 'AI の機能')
    expect(afterAi?.expanded).toBe(false)
    expect(Math.abs(afterAi.cardHeight - aiBefore.headHeight)).toBeLessThanOrEqual(1)
    expect(Math.abs(afterAi.titleTopOffset - aiBefore.titleTopOffset)).toBeLessThanOrEqual(1)
  })
}
