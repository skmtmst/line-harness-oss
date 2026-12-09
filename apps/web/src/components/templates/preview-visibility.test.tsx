// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { CreatePage } from './create-page'

beforeEach(() => { window.localStorage.clear() })
afterEach(cleanup)

const page = (title: string) => <CreatePage title={title} preview={<p>{`${title}の見本`}</p>} footerActions={null}><p>入力欄</p></CreatePage>
const aside = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-template-region="preview"]')!

it('開いているときは列の中に［プレビューを隠す］だけを出し、題の行には出さない', () => {
  const view = render(page('カルーセルを作る'))
  expect(aside(view.container).hidden).toBe(false)
  expect(screen.getByRole('button', { name: 'プレビューを隠す' })).toBeTruthy()
  expect(view.container.querySelector('[data-preview-toggle="show"]')).toBeNull()
  expect(screen.getByText('カルーセルを作るの見本')).toBeTruthy()
})

it('隠すと列を畳み、題の行の［プレビューを見る］で戻せる。見本は外さない', () => {
  const view = render(page('カルーセルを作る'))
  fireEvent.click(screen.getByRole('button', { name: 'プレビューを隠す' }))
  expect(aside(view.container).hidden).toBe(true)
  expect(aside(view.container).textContent).toContain('カルーセルを作るの見本')
  const show = view.container.querySelector('[data-preview-toggle="show"] button') as HTMLButtonElement
  expect(show.textContent).toBe('プレビューを見る')
  fireEvent.click(show)
  expect(aside(view.container).hidden).toBe(false)
  expect(view.container.querySelector('[data-preview-toggle="show"]')).toBeNull()
})

it('隠した状態は覚えていて、ほかの作る画面を開いても隠れたまま', () => {
  const first = render(page('カルーセルを作る'))
  fireEvent.click(screen.getByRole('button', { name: 'プレビューを隠す' }))
  first.unmount()
  const second = render(page('リッチメニューを作る'))
  expect(aside(second.container).hidden).toBe(true)
  expect(second.container.querySelector('[data-preview-toggle="show"] button')).toBeTruthy()
})

it('同じ画面に並ぶ別の欄も、同じ状態で一緒に切り替わる', () => {
  const view = render(<>{page('左')}{page('右')}</>)
  const hides = screen.getAllByRole('button', { name: 'プレビューを隠す' })
  act(() => { fireEvent.click(hides[0]) })
  expect([...view.container.querySelectorAll<HTMLElement>('[data-template-region="preview"]')].map(node => node.hidden)).toEqual([true, true])
})

it('プレビューの無い画面には、開閉のボタンを出さない', () => {
  window.localStorage.setItem('musubo:create-preview-hidden', '1')
  const view = render(<CreatePage title="設定" footerActions={null}><p>入力欄</p></CreatePage>)
  expect(view.container.querySelector('[data-preview-toggle]')).toBeNull()
})
