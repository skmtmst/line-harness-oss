import test from 'node:test'
import assert from 'node:assert/strict'
import { templatePage, capture } from './templates-lane-helper.mjs'
import { mockFetch } from './mock-local.mjs'
async function sampleFixture(method, path) {
  const result = await mockFetch(method, path)
  if (method === 'GET' && new URL(path, 'http://localhost').pathname === '/api/templates') {
    const json = JSON.parse(result.body)
    if (Array.isArray(json.data) && json.data[0]) json.data[0].name = `【見本】${json.data[0].name}`
    return { ...result, body: JSON.stringify(json) }
  }
  return result
}

for (const width of [1152, 1440]) test(`見本の札を出さず名前は編集、行は右欄を開く ${width}`, async () => {
  const { browser, page } = await templatePage('/templates', width, sampleFixture)
  try {
    const row = page.locator('tr[data-row-id]').filter({ hasText: '【見本】' }).first()
    await row.waitFor()
    assert.equal(await row.getByText('見本', { exact: true }).count(), 0)
    const link = row.locator('a[data-row-link]').first()
    assert.ok(new URL(await link.getAttribute('href'), page.url()).pathname === '/templates/edit')
    await row.locator('[data-list-name-description]').click()
    const panel = page.getByRole('dialog')
    await panel.waitFor()
    assert.equal(await page.locator('tr[data-row-id]').count() > 0, true)
    assert.equal(await panel.locator('[data-line-preview-part="device-frame"]').count(), 1)
    await capture(page, 'ecf08a3d-sample-row', width)
  } finally { await page.close(); await browser.close() }
})
