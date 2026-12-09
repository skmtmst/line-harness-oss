import test from 'node:test'
import assert from 'node:assert/strict'
import { connectGuardBrowser } from './browser-session.mjs'
import { openFriendsHq, shot } from './friends-hq-fixture.mjs'

async function measure(page) {
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="友だちの画面"]')
    const row = nav?.parentElement
    const actions = row?.lastElementChild
    if (!row || actions === nav) return { valid: false }
    const n = nav.getBoundingClientRect(), a = actions.getBoundingClientRect()
    return { valid: Math.abs(n.top - a.top) < 30 && a.left >= n.right && a.right <= innerWidth,
      line: parseFloat(getComputedStyle(row).borderBottomWidth) }
  })
}
for (const width of [1152, 1440]) for (const [name, route] of [
  ['merged', '/friends?tab=merged'], ['duplicates', '/friends?tab=duplicates'], ['uid', '/friends/migrations?tab=uid'],
]) test(`友だちのタブと操作・下線 ${name} ${width}`, async () => {
  const browser = await connectGuardBrowser()
  let page
  try {
    page = await openFriendsHq(browser, route, width)
    await page.locator('nav[aria-label="友だちの画面"]').waitFor()
    const good = await measure(page)
    assert.equal(good.valid, true, JSON.stringify(good))
    assert.ok(good.line >= 1, JSON.stringify(good))
    await shot(page, `c763070c-${name}`, width)
    const nav = page.locator('nav[aria-label="友だちの画面"]')
    await nav.evaluate(el => el.parentElement.style.borderBottomWidth = '0')
    assert.equal((await measure(page)).line, 0, '下線を消すと検知する')
  } finally { await page?.close(); await browser.close() }
})
