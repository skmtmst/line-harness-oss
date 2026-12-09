import test from 'node:test'
import assert from 'node:assert/strict'
import { connectGuardBrowser } from './browser-session.mjs'
import { openFriendsHq } from './friends-hq-fixture.mjs'
for (const width of [1024,1152,1440,1920]) test(`友だち・統括の修正画面の横はみ出し ${width}`,async()=>{
  const browser=await connectGuardBrowser()
  try{
    for(const route of ['/friends?tab=merged','/friends?tab=duplicates','/friends/migrations?tab=uid','/tags/fields/new','/hq','/hq/broadcasts']) {
      const page=await openFriendsHq(browser,route,width)
      try{
        await page.locator('[data-page-template]').first().waitFor()
        const bad=await page.evaluate(()=>{
          const targets=[document.documentElement,...document.querySelectorAll('[data-page-template],nav[aria-label="友だちの画面"] a, [data-list-toolbar] button, [data-list-toolbar] input')]
          return targets.filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&(r.right>innerWidth+1||r.left< -1)}).map(el=>({tag:el.tagName,label:el.getAttribute('aria-label'),right:el.getBoundingClientRect().right}))
        })
        assert.deepEqual(bad,[],`${route}: ${JSON.stringify(bad)}`)
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route)
      } finally{await page.close()}
    }
  } finally{await browser.close()}
})
