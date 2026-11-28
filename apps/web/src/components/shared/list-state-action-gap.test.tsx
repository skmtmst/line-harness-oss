// @vitest-environment happy-dom
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Window } from 'happy-dom'
import postcss from 'postcss'
import { expect, test } from 'vitest'
import Button from './button'
import ListState from './list-state'

/* 空・権限なし・機能オフの案内で、ボタンが2つ以上並ぶときにくっつけない（/pools・/recipes・機能オフの /mileage）。 */
test.each([
  ['forbidden', <ListState key="f" kind="forbidden" action={<Button href="/settings">機能設定を開く</Button>} />],
  ['empty', <ListState key="e" kind="empty" title="使えるレシピがありません" action={<><Button href="/automations/new">自動化を自分で作る</Button><Button href="/scenarios">シナリオを自分で作る</Button></>} />],
])('実際のCSSで %s の操作の段のボタンの間を 8 あける', async (_kind, element) => {
  const window = new Window()
  try {
    const style = document.querySelector('style[data-vite-dev-id$="/list-state.module.css"]')
    expect(style?.textContent).toBeTruthy()
    const css = postcss.parse(style!.textContent!)
    css.walkAtRules('layer', rule => { if (rule.nodes) rule.replaceWith(...rule.nodes); else rule.remove() })
    const sheet = window.document.createElement('style')
    sheet.textContent = css.toString()
    window.document.head.append(sheet)
    window.document.documentElement.style.setProperty('--space-8', '8px')
    window.document.body.innerHTML = renderToStaticMarkup(element)
    const buttons = [...window.document.querySelectorAll('a, button')]
    expect(buttons.length).toBeGreaterThanOrEqual(2)
    const row = window.getComputedStyle(buttons[0].parentElement!)
    expect(row.display).toBe('flex')
    expect(row.flexWrap).toBe('wrap')
    expect(row.columnGap || row.gap).toBe('8px')
  } finally {
    await window.happyDOM.close()
  }
})
