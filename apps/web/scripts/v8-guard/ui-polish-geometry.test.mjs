import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { connectGuardBrowser } from './browser-session.mjs'

const web = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replace(/:global\(([^)]+)\)/g, '$1')
const globals = web('src/app/globals.css')
const css = (name) => web(`src/components/shared/${name}.module.css`)

test('expandable複数行入力は既定1行で収まり、ホバー・フォーカス・入力で複数行へ広がる', async () => {
  const browser = await connectGuardBrowser()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    await page.setContent(`<html><style>${globals}\n${css('text-field')}\n*{box-sizing:border-box}</style><body style="padding:24px"><div style="width:400px"><textarea class="field multi multiExpandable" data-expandable="" rows="1" placeholder="友だちには表示されません"></textarea></div></body></html>`)
    const area = page.locator('textarea')
    const height = () => area.evaluate(el => el.getBoundingClientRect().height)
    assert.ok(await height() <= 40, `既定で1行に収まっていない: ${await height()}`)

    await area.hover()
    await page.waitForTimeout(180)
    assert.ok(await height() >= 110, `ホバーで広がっていない: ${await height()}`)

    await page.mouse.move(0, 0)
    await page.waitForTimeout(180)
    assert.ok(await height() <= 40, `ホバー解除で1行に戻らない: ${await height()}`)

    await area.focus()
    await page.waitForTimeout(180)
    assert.ok(await height() >= 110, `フォーカスで広がっていない: ${await height()}`)

    await area.evaluate(el => { el.setAttribute('data-filled', ''); el.blur() })
    await page.waitForTimeout(180)
    assert.ok(await height() >= 110, `入力済みで広がったままにならない: ${await height()}`)
  } finally { await browser.close() }
})

test('面選択の画像高さは右の6行一覧の高さにそろう', async () => {
  const browser = await connectGuardBrowser()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    const rows = ['A', 'B', 'C', 'D', 'E', 'F'].map((letter, idx) => `<li><button type="button" class="row"${idx === 1 ? ' data-selected=""' : ''}><span class="letter">${letter}</span><span class="name">面${letter}</span><span class="unset">未設定</span></button></li>`).join('')
    await page.setContent(`<html><style>${globals}\n${css('tap-area-editor')}\n*{box-sizing:border-box}</style><body style="padding:24px"><div class="root" style="width:820px"><section class="plain"><div class="body"><div class="canvas" data-tap-area-canvas="image"><div class="image" style="aspect-ratio:1"></div></div><ul class="list">${rows}</ul></div></section></div></body></html>`)
    const metrics = await page.evaluate(() => ({
      image: document.querySelector('.image').getBoundingClientRect().height,
      list: document.querySelector('.list').getBoundingClientRect().height,
    }))
    assert.ok(Math.abs(metrics.image - metrics.list) <= 2, `画像の高さが6行一覧とずれている: ${JSON.stringify(metrics)}`)
  } finally { await browser.close() }
})

test('道具の段のスイッチは共通スイッチと同じ軌道寸法と角丸を保つ', async () => {
  const browser = await connectGuardBrowser()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    await page.setContent(`<html><style>${globals}\n${css('toggle')}\n*{box-sizing:border-box}</style><body style="padding:24px;display:flex;gap:16px;align-items:center"><button type="button" role="switch" class="toggle" id="std" aria-checked="false"></button><button type="button" role="switch" class="toggle" id="tb" data-size="toolbar" aria-checked="false"></button></body></html>`)
    const metrics = await page.evaluate(() => {
      const read = (id) => {
        const el = document.getElementById(id)
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return { width: rect.width, height: rect.height, borderTop: style.borderTopWidth, borderBottom: style.borderBottomWidth }
      }
      return { std: read('std'), tb: read('tb') }
    })
    assert.deepEqual(metrics.tb, metrics.std)
  } finally { await browser.close() }
})

test('上段の印がある選択カードは印の行の上に余計な上余白を作らない', async () => {
  const browser = await connectGuardBrowser()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    await page.setContent(`<html><style>${globals}\n${css('radio-card')}\n*{box-sizing:border-box}</style><body style="padding:24px"><div style="width:240px"><label class="card" data-top-icon="" data-content-placement="below-indicator"><span class="topIcon"><svg width="16" height="16"></svg></span><input type="radio" class="radio" checked /><span class="body"><strong class="title">1行テキスト</strong><small class="note">名前・番号など</small></span></label></div></body></html>`)
    const metrics = await page.evaluate(() => {
      const card = document.querySelector('.card').getBoundingClientRect()
      const icon = document.querySelector('.topIcon').getBoundingClientRect()
      const radio = document.querySelector('.radio').getBoundingClientRect()
      return { iconTopOffset: icon.top - card.top, radioTopOffset: radio.top - card.top }
    })
    assert.ok(Math.abs(metrics.iconTopOffset - metrics.radioTopOffset) <= 2, `印が右上の丸より下の段に落ちている: ${JSON.stringify(metrics)}`)
  } finally { await browser.close() }
})
