// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Button from './button'
import FilterChip from './filter-chip'
import IconButton from './icon-button'
import Pagination from './pagination'
import { RowActions } from './row-actions'
import { Tabs } from './tabs'

const readShared = (name: string) => readFileSync(join(__dirname, name), 'utf8')
const GLOBALS_CODE = readShared('../../app/globals.css').replace(/\/\*[\s\S]*?\*\//g, '')

afterEach(cleanup)

describe('主要操作の最小高さ・タッチ44px・ホバー契約', () => {
  it('素のボタンはベース層で 32px を下回らない（高い部品はそのまま）', () => {
    expect(GLOBALS_CODE).toMatch(/button:not\(\[role="switch"\]\),\s*\[role="button"\]\s*\{\s*min-height:\s*32px;/)
  })

  it('行内ボタン・チップ・ページネーション・タブ・共通ボタン・お気に入り星アイコンの寸法CSSを持つ', () => {
    expect(readShared('row-actions.module.css')).toMatch(/\.action\s*\{[^}]*height:\s*32px/s)
    expect(readShared('pagination.module.css')).toMatch(/\.item\s*\{[^}]*height:\s*32px/s)
    expect(readShared('tabs.module.css')).toMatch(/:root \.list \.tab\.tab\s*\{[^}]*height:\s*var\(--tpl-tabs-h\)/s)
    expect(readShared('button.module.css')).toMatch(/:root \.standard,\s*:root \.field\s*\{[^}]*height:\s*var\(--tpl-button-h\)/s)
    expect(readShared('icon-button.module.css')).toContain("[data-size='small']")
    expect(GLOBALS_CODE).toMatch(/--tpl-hb-star:\s*24px/)
  })

  it('ベース層と共通部品CSSでタッチ端末 44px を確保する', () => {
    expect(GLOBALS_CODE).toMatch(
      /@media \(pointer: coarse\)\s*\{\s*button:not\(\[role="switch"\]\),\s*\[role="button"\]\s*\{\s*min-height:\s*44px;/,
    )
    expect(readShared('row-actions.module.css')).toMatch(/@media \(pointer: coarse\)\s*\{[^}]*\.action\s*\{[^}]*height:\s*44px/s)
    expect(readShared('filter-chip.css')).toMatch(/@media \(pointer: coarse\)\s*\{\s*\.v6-filter-chip\s*\{\s*min-height:\s*44px;/)
    expect(readShared('pagination.module.css')).toMatch(/@media \(pointer: coarse\)\s*\{\s*\.item\s*\{\s*min-height:\s*44px;/)
    expect(readShared('icon-button.module.css')).toMatch(/@media \(pointer: coarse\)\s*\{\s*\.button\s*\{[^}]*height:\s*44px/s)
  })

  it('ホバーは hover:hover かつ pointer:fine の中にだけ書き、transition: all を使わない', () => {
    expect(GLOBALS_CODE).toContain('@media (hover: hover) and (pointer: fine)')
    expect(GLOBALS_CODE).toMatch(/button:not\(:disabled, \[role="switch"\]\):hover,[\s\S]*?background-color:\s*var\(--color-canvas-sunken\)/)
    expect(GLOBALS_CODE).toMatch(/a:hover\s*\{\s*color:\s*var\(--color-action-hover\);\s*\}/)
    expect(GLOBALS_CODE).not.toMatch(/transition(?:-property)?\s*:\s*all\b/)
    const buttonCss = readShared('button.module.css')
    expect(buttonCss).toContain('.secondary:hover:not(:disabled)')
    expect(buttonCss).toContain('min-height:')
  })

  it('共通Button・IconButton・FilterChip・Pagination・RowActions・Tabsが実操作要素として描画される', () => {
    render(
      <div>
        <Button variant="primary">保存する</Button>
        <Button variant="secondary">キャンセル</Button>
        <IconButton size="small" variant="plain" aria-label="お気に入りにする">★</IconButton>
      </div>,
    )
    expect(screen.getByRole('button', { name: '保存する' }).className).toMatch(/primary/)
    expect(screen.getByRole('button', { name: 'キャンセル' }).className).toMatch(/secondary/)
    expect(screen.getByRole('button', { name: 'お気に入りにする' }).getAttribute('data-size')).toBe('small')

    const chipHtml = renderToStaticMarkup(<FilterChip selected={false} onChange={vi.fn()}>未対応</FilterChip>)
    expect(chipHtml).toContain('<button')
    expect(chipHtml).toContain('v6-filter-chip')
    expect(chipHtml).toContain('aria-pressed="false"')

    const pageHtml = renderToStaticMarkup(<Pagination page={2} pageCount={5} onPageChange={vi.fn()} />)
    expect(pageHtml).toContain('<nav aria-label="ページ送り"')
    expect(pageHtml).toContain('aria-current="page"')

    const rowHtml = renderToStaticMarkup(
      <RowActions subjectName="来店お礼" detail={{ href: '/templates/detail?id=t1' }} edit={{ onClick: vi.fn() }} />,
    )
    expect(rowHtml).toContain('詳細')
    expect(rowHtml).not.toContain('編集')
    expect(rowHtml).toContain('来店お礼のその他操作')

    const tabsHtml = renderToStaticMarkup(
      <Tabs items={[{ label: 'すべて', href: '/friends', current: true }, { label: '未対応', count: 3, onClick: vi.fn() }]} />,
    )
    expect(tabsHtml).toContain('<nav')
    expect(tabsHtml).toContain('未対応')
    expect(tabsHtml).toContain('3')
  })
})
