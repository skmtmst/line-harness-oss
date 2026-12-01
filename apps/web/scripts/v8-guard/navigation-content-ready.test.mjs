import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { trackPendingApiRequests, waitForNavigationContent } from './navigation-content-ready.mjs'

const main = {}
const request = (path, navigation = false) => ({ url: () => `http://localhost${path}`, isNavigationRequest: () => navigation, frame: () => main })
const setup = () => {
  const page = new EventEmitter()
  page.mainFrame = () => main
  page.evaluate = async () => ({ text: true, busy: false })
  page.waitForTimeout = ms => new Promise(resolve => setTimeout(resolve, ms))
  return { page, pending: trackPendingApiRequests(page) }
}

test('navigation drops old requests, but waits for new requests', async () => {
  const { page, pending } = setup()
  const old = request('/api/old'), current = request('/api/current')
  page.emit('request', old)
  page.emit('request', request('/next', true))
  page.emit('request', current)
  await assert.rejects(waitForNavigationContent(page, pending, 300), /pendingApi=1/)
  page.emit('requestfinished', current)
  await waitForNavigationContent(page, pending, 1000)
})

test('failed requests are removed', async () => {
  const { page, pending } = setup()
  const failed = request('/api/failure')
  page.emit('request', failed)
  page.emit('requestfailed', failed)
  await waitForNavigationContent(page, pending, 1000)
})
