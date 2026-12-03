import test from 'node:test'
import assert from 'node:assert/strict'
import { connectGuardBrowser } from './browser-session.mjs'
import { openPage } from './browser-env.mjs'
import { stubApi } from './speed-budget.mjs'
import { mockFetch } from './mock-local.mjs'

/* 登録の内容を編集する窓：4つの開閉の行が共通の矢印を使い、既定の三角を出さない。 */
for (const width of [1440, 1152]) {
  test(`登録の内容を編集する窓の開閉の行が共通の矢印で動く ${width}`, async () => {
    const browser = await connectGuardBrowser()
    let page
    try {
      const adapter = {
        newPage: async (options) => {
          const nextPage = await browser.newPage(options)
          await stubApi(nextPage, mockFetch)
          return nextPage
        },
      }
      page = await openPage(adapter, {
        baseUrl: process.env.V8_GUARD_BASE || 'http://127.0.0.1:4310',
        route: '/hq',
        width,
        stable: true,
        requireSuccess: true,
      })
      await page.locator('article button[aria-label$="の設定"]').first().click()
      await page.getByRole('button', { name: 'LINE の登録内容を編集' }).click()
      const dialog = page.getByRole('dialog', { name: '登録の内容を編集する' })
      await dialog.waitFor()

      const expectedTitles = ['Messaging API', 'LINE Login（任意）', 'LIFF（任意）', 'ブランド設定（OGP）']
      const before = await dialog.evaluate((root) => {
        return [...root.querySelectorAll('details')].map((details) => {
          const summary = details.querySelector('summary')
          const svg = summary?.querySelector('svg')
          const summaryStyle = summary ? getComputedStyle(summary) : null
          const svgStyle = svg ? getComputedStyle(svg) : null
          return {
            open: details.open,
            text: summary?.textContent?.trim() ?? '',
            display: summaryStyle?.display ?? '',
            listStyleType: summaryStyle?.listStyleType ?? '',
            hasSvg: Boolean(svg),
            svgWidth: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
            svgHeight: svg ? Math.round(svg.getBoundingClientRect().height) : 0,
            rotate: svgStyle?.rotate ?? '',
          }
        })
      })

      assert.equal(before.length, 4, `4つの開閉の行が見つかりません: ${JSON.stringify(before)}`)
      for (const [index, title] of expectedTitles.entries()) {
        const item = before[index]
        assert.ok(item.text.includes(title), `見出しが一致しません: ${JSON.stringify(item)}`)
        assert.ok(!/[▶▼▸▾]/.test(item.text), `三角文字が残っています: ${JSON.stringify(item)}`)
        assert.equal(item.display, 'flex', `summary は flex で既定の三角を出さない: ${JSON.stringify(item)}`)
        assert.equal(item.listStyleType, 'none', `list-style-type は none: ${JSON.stringify(item)}`)
        assert.equal(item.hasSvg, true, `共通の矢印 SVG がありません: ${JSON.stringify(item)}`)
        assert.equal(item.svgWidth, 16, `矢印幅は 16px: ${JSON.stringify(item)}`)
        assert.equal(item.svgHeight, 16, `矢印高さは 16px: ${JSON.stringify(item)}`)
      }

      const targetSummary = dialog.locator('details > summary').nth(3)
      const wasOpen = before[3].open
      await targetSummary.click()
      const afterToggle = await dialog.locator('details').nth(3).evaluate((details) => ({
        open: details.open,
        rotate: getComputedStyle(details.querySelector('summary svg')).rotate,
      }))
      assert.equal(afterToggle.open, !wasOpen, 'クリックで開閉が切り替わること')
      assert.equal(afterToggle.rotate, afterToggle.open ? '180deg' : 'none', `開閉に応じて矢印が回ること: ${JSON.stringify(afterToggle)}`)
    } finally {
      await page?.close()
      await browser.close()
    }
  })
}
