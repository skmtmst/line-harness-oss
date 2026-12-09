import test from 'node:test'
import assert from 'node:assert/strict'
import { templatePage, capture } from './templates-lane-helper.mjs'
for (const kind of ['rich_message', 'rich_video']) for (const width of [1152, 1440]) test(`${kind}の見え方に説明カードを重ねない ${width}`, async () => {
  const { browser, page } = await templatePage(`/templates/edit?kind=${kind}`, width)
  try {
    await page.getByRole('heading', { name: kind === 'rich_video' ? 'リッチビデオを作る' : 'リッチメッセージを作る' }).waitFor()
    const launch = page.getByRole('button', { name: /プレビューを見る|LINE.*見え方/ })
    if (await launch.isVisible()) await launch.click()
    await page.getByRole('heading', { name: '届き方', exact: true }).waitFor()
    assert.equal(await page.getByRole('heading', { name: /との違い/ }).count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await capture(page, `0d7e328b-${kind}`, width)
  } finally { await page.close(); await browser.close() }
})
