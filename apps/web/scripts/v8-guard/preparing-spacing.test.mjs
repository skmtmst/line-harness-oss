import test from 'node:test'
import assert from 'node:assert/strict'
import { connectGuardBrowser } from './browser-session.mjs'
import { mockFetch } from './mock-local.mjs'
import { openFriendsHq, shot } from './friends-hq-fixture.mjs'
async function gap(page) {
  return page.evaluate(()=>{
    const body=document.querySelector('[data-shared-part="preparing-dialog"]')
    const link=[...document.querySelectorAll('[role="dialog"] a')].find(el=>el.textContent.includes('お知らせを見る'))
    return link.getBoundingClientRect().top-body.querySelector('p:last-of-type').getBoundingClientRect().bottom
  })
}
for(const width of [1152,1440]) test(`準備中の補足とお知らせボタンの間隔 ${width}`,async()=>{
  const browser=await connectGuardBrowser();let page
  try {
    page=await openFriendsHq(browser,'/chats',width,async(method,path)=>{
      if(path.split('?')[0]==='/api/instagram/connections')return{status:200,body:JSON.stringify({success:true,data:{connections:[{id:'test-ig',state:'connected'}]}}),headers:{'content-type':'application/json'}}
      return mockFetch(method,path)
    })
    await page.getByRole('tab',{name:'Instagram',exact:true}).click()
    await page.getByRole('dialog',{name:'現在準備中です'}).waitFor()
    const good=await gap(page)
    assert.ok(good>=8 && good<=20,`間隔 ${good}px`)
    await shot(page,'01f5f956',width)
    await page.getByRole('link',{name:'お知らせを見る'}).evaluate(el=>el.style.marginTop='24px')
    assert.ok(await gap(page)>20,'余分な24pxを戻すと検知する')
  }catch(error){ if(page){console.log((await page.locator("main").innerText().catch(()=>page.locator("body").innerText())).slice(-5000));await shot(page,"failed-preparing-spacing",width)} throw error }finally{await page?.close();await browser.close()}
})
