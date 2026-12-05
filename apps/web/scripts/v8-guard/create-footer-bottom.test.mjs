import test from 'node:test'
import assert from 'node:assert/strict'
import { connectGuardBrowser } from './browser-session.mjs'
import { openPage } from './browser-env.mjs'

test('作成・編集の操作帯は画面下に浮かずページ末尾にあり、編集中の離脱で必ず確認を出す', async () => {
  const browser = await connectGuardBrowser()
  const baseUrl = process.env.V8_GUARD_URL || process.env.V8_GUARD_BASE || 'http://127.0.0.1:4310'
  try {
    for (const [width, height] of [[1440, 800], [1152, 768]]) {
      const page = await openPage(browser, { baseUrl, route: '/templates/edit?kind=rich_video', width, height, stable: true })
      try {
        await page.getByRole('heading', { name: 'リッチビデオを作る' }).waitFor()
        await page.locator('[data-template-region="footer"] [data-shared-part="sticky-bar"]').waitFor()
        await page.evaluate(() => document.fonts.ready)

        const inspect = () => page.evaluate(() => {
          const main = document.querySelector('main#main-content')
          const content = document.querySelector('[data-template-region="content"]')
          const footer = document.querySelector('[data-template-region="footer"]')
          const bar = footer.querySelector('[data-shared-part="sticky-bar"]')
          const footerStyle = getComputedStyle(footer)
          const barStyle = getComputedStyle(bar)
          const cRect = content.getBoundingClientRect()
          const fRect = footer.getBoundingClientRect()
          return {
            footerPosition: footerStyle.position,
            barPosition: barStyle.position,
            barShadow: barStyle.boxShadow,
            footerBelowContent: fRect.top >= cRect.bottom - 2,
            mainScrollable: main.scrollHeight > main.clientHeight,
            overflowX: document.documentElement.scrollWidth - innerWidth,
          }
        })

        const good = await inspect()
        assert.equal(good.footerPosition, 'static', `${width}: footer must be static`)
        assert.equal(good.barPosition, 'static', `${width}: sticky-bar must be static`)
        assert.equal(good.barShadow, 'none', `${width}: sticky-bar must not have floating shadow`)
        assert.equal(good.footerBelowContent, true, `${width}: footer must sit below content`)
        assert.equal(good.overflowX, 0, `${width}: horizontal overflow must be 0`)

        const fault = await page.addStyleTag({ content: '[data-template-region="footer"], [data-shared-part="sticky-bar"] { position: sticky !important; bottom: 12px !important; }' })
        const broken = await inspect()
        assert.equal(broken.footerPosition, 'sticky')
        assert.equal(broken.barPosition, 'sticky')
        await fault.evaluate(el => el.remove())
        const restored = await inspect()
        assert.equal(restored.footerPosition, 'static')
        assert.equal(restored.barPosition, 'static')

        const nameInput = page.getByLabel('テンプレート名', { exact: false }).first()
        await nameInput.fill('変更中のリッチビデオ')
        await page.locator('a[href="/templates"]:visible').first().click()
        const dialog = page.getByRole('dialog', { name: '保存していない変更があります' })
        await dialog.waitFor()
        await dialog.getByRole('button', { name: '編集を続ける' }).click()
        assert.equal(await nameInput.inputValue(), '変更中のリッチビデオ')

        await page.locator('[data-template-region="footer"]').getByRole('link', { name: 'キャンセル' }).click()
        await dialog.waitFor()
        await dialog.getByRole('button', { name: '編集を続ける' }).click()
        assert.equal(await nameInput.inputValue(), '変更中のリッチビデオ')
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
})

test('運営お問い合わせと引き継ぎ画面の操作帯も浮かせず通常配置で、書きかけの返信離脱で確認が出る', async () => {
  const browser = await connectGuardBrowser()
  const baseUrl = process.env.V8_GUARD_URL || process.env.V8_GUARD_BASE || 'http://127.0.0.1:4310'
  try {
    for (const [width, height] of [[1440, 800], [1152, 768]]) {
      const page = await openPage(browser, { baseUrl, route: '/ops/support', width, height, stable: true })
      try {
        const bar = page.locator('[data-shared-part="sticky-bar"][data-presentation="support-reply"]')
        await bar.waitFor()
        await page.evaluate(() => document.fonts.ready)
        const pos = await bar.evaluate(el => getComputedStyle(el).position)
        assert.equal(pos, 'static', `${width}: support-reply bar must be static`)

        const fault = await page.addStyleTag({ content: '[data-shared-part="sticky-bar"][data-presentation="support-reply"] { position: sticky !important; bottom: 0 !important; }' })
        assert.equal(await bar.evaluate(el => getComputedStyle(el).position), 'sticky', `${width}: fault detection`)
        await fault.evaluate(el => el.remove())
        assert.equal(await bar.evaluate(el => getComputedStyle(el).position), 'static', `${width}: restored`)

        const replyBox = page.getByRole('textbox', { name: '返信', exact: true })
        await replyBox.fill('変更中の返信テキスト')
        const navLink = page.locator('a[href="/ops/tenants"]:visible').first()
        if (await navLink.count()) {
          await navLink.click()
          const dialog = page.getByRole('dialog', { name: '保存していない変更があります' })
          await dialog.waitFor()
          await dialog.getByRole('button', { name: '編集を続ける' }).click()
          assert.equal(await replyBox.inputValue(), '変更中の返信テキスト')
        }
      } finally {
        await page.close()
      }
    }
  } finally {
    await browser.close()
  }
})
