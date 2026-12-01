import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { trackPendingApiRequests, waitForNavigationContent } from './navigation-content-ready.mjs'

const frame = (path = '/') => ({ url: () => `http://localhost${path}` })
const request = (path, { navigation = false, owner } = {}) => ({ url: () => `http://localhost${path}`, isNavigationRequest: () => navigation, frame: () => owner })
const setup = () => {
  const page = new EventEmitter(), main = frame('/next#section')
  page.mainFrame = () => main
  page.evaluate = async () => ({ text: true, busy: false })
  page.waitForTimeout = ms => new Promise(resolve => setTimeout(resolve, ms))
  return { page, main, pending: trackPendingApiRequests(page) }
}

test('committed navigation drops old requests including requests started during navigation, but waits for new requests', async () => {
  const { page, main, pending } = setup()
  const old = request('/api/old'), late = request('/api/late'), current = request('/api/current')
  page.emit('request', old)
  page.emit('request', request('/next', { navigation: true, owner: main }))
  page.emit('request', late)
  assert.equal(pending.size, 2)
  page.emit('framenavigated', main)
  assert.equal(pending.size, 0)
  page.emit('request', current)
  await assert.rejects(waitForNavigationContent(page, pending, 300), /pendingApi=1/)
  page.emit('requestfinished', current)
  await waitForNavigationContent(page, pending, 1000)
})

test('child frame and SPA navigations do not discard pending requests', () => {
  const { page, main, pending } = setup(), child = frame('/child')
  const api = request('/api/current')
  page.emit('request', api)
  page.emit('request', request('/child', { navigation: true, owner: child }))
  page.emit('framenavigated', child)
  page.emit('framenavigated', main)
  assert.ok(pending.has(api))
})

test('SPA URL change during a pending document navigation preserves requests', () => {
  const { page, main, pending } = setup(), api = request('/api/current')
  page.emit('request', api)
  page.emit('request', request('/different', { navigation: true, owner: main }))
  page.emit('framenavigated', main)
  assert.ok(pending.has(api))
})

test('uncommitted downloads, 204 and failed navigations preserve pending requests', () => {
  for (const event of ['requestfinished', 'requestfailed']) {
    const { page, main, pending } = setup(), api = request('/api/current')
    const nav = request('/next', { navigation: true, owner: main })
    page.emit('request', api)
    page.emit('request', nav)
    page.emit(event, nav)
    page.emit('framenavigated', main)
    assert.ok(pending.has(api))
  }
})

test('failed requests are removed', async () => {
  const { page, pending } = setup(), failed = request('/api/failure')
  page.emit('request', failed)
  page.emit('requestfailed', failed)
  await waitForNavigationContent(page, pending, 1000)
})

test('Chromium keeps new document requests after a navigation commits', async () => {
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch()
  const page = await browser.newPage()
  let releaseNavigation, releaseApi
  const navigationGate = new Promise(resolve => { releaseNavigation = resolve })
  const apiGate = new Promise(resolve => { releaseApi = resolve })
  try {
    await page.route('http://guard.test/**', async route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/next') await navigationGate
      if (path.startsWith('/api/')) await apiGate
      await route.fulfill({ contentType: 'text/html', body: path === '/next' ? '<main>next</main><script>fetch("/api/new")</script>' : '<main>old</main>' }).catch(() => {})
    })
    await page.goto('http://guard.test/old')
    const pending = trackPendingApiRequests(page)
    await page.evaluate(() => { setTimeout(() => fetch('/api/old').catch(() => {}), 200) })
    const navigationStarted = page.waitForRequest(request => request.url() === 'http://guard.test/next')
    const navigating = page.goto('http://guard.test/next', { waitUntil: 'domcontentloaded' })
    await navigationStarted
    const oldStarted = page.waitForRequest(request => request.url() === 'http://guard.test/api/old')
    await oldStarted
    assert.equal(pending.size, 1)
    const newStarted = page.waitForRequest(request => request.url() === 'http://guard.test/api/new')
    releaseNavigation()
    await navigating
    await newStarted
    assert.deepEqual([...pending].map(request => new URL(request.url()).pathname), ['/api/new'])
    await assert.rejects(waitForNavigationContent(page, pending, 300), /pendingApi=1/)
    releaseApi()
    await waitForNavigationContent(page, pending, 3000)
  } finally {
    releaseNavigation?.()
    releaseApi?.()
    await browser.close()
  }
})
