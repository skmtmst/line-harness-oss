// @vitest-environment happy-dom
import React from 'react'
import { readUiSource as readFileSync } from '../../../scripts/test-ui-source.mjs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ListToolbar, { ListToolbarSort } from '../shared/list-toolbar'
import PageSizeSelect from '../shared/page-size-select'
import FilterChip from '../shared/filter-chip'
import InboxFilterPanel from '../chats/inbox-filter-panel'

const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8')

afterEach(cleanup)

describe('一覧フィルターバーと絞り込み部品の統一契約', () => {
  it('共通ListToolbarは「検索 → 絞り込み → 並び順 → 表示件数」の順にDOMへ描画する', () => {
    const { container } = render(
      React.createElement(ListToolbar, {
        search: { placeholder: '名前で探す', value: '', onChange: vi.fn() },
        filters: React.createElement(FilterChip, { selected: false, onChange: vi.fn() }, '公開中'),
        trailing: React.createElement(React.Fragment, null,
          React.createElement(ListToolbarSort, {
            value: 'newest',
            onChange: vi.fn(),
            options: [{ value: 'newest', label: '新しい順' }],
          }),
          React.createElement(PageSizeSelect, { value: 20, onChange: vi.fn() }),
        ),
      }),
    )
    const search = screen.getByRole('searchbox')
    const chip = screen.getByRole('button', { name: '公開中' })
    const sort = screen.getByRole('button', { name: /並び/ })
    const pageSize = screen.getByRole('button', { name: /件数|20件/ })

    expect(search.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(chip.compareDocumentPosition(sort) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sort.compareDocumentPosition(pageSize) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelector('select')).toBeNull()
  })

  it('チャットの担当者絞り込みは絞り込みパネル内だけに配置し、一覧上に重複させない', () => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    render(
      React.createElement(InboxFilterPanel, {
        open: true,
        value: { status: 'all', assignee: 'all', channel: 'all', unreadOnly: false },
        operators: [{ id: 'op-1', name: '佐藤' }],
        anchorRef: { current: anchor },
        onChange: vi.fn(),
        onReset: vi.fn(),
        onClose: vi.fn(),
      }),
    )
    expect(screen.getByRole('button', { name: '担当者で絞り込む' })).toBeTruthy()
    expect(read('../../v8/inbox-chat/inbox-list-view.tsx')).not.toContain('aria-label="担当者で絞り込む"')
    expect(read('../chats/inbox-filter-panel.tsx')).not.toContain('>担当者</span>')
    anchor.remove()
  })

  it('一覧画面に禁止された旧セレクト・旧絞り込み見出し・押せない保存検索札を残さない', () => {
    for (const rel of ['../../v8/reminders/list.tsx', '../../v8/auto-replies/list.tsx', '../../app/webinars/page.tsx']) {
      const source = read(rel)
      expect(source).not.toMatch(/<Select[^)]*aria-label="並び順"/)
      expect(source).not.toMatch(/<Select[^)]*aria-label="表示件数"/)
    }
    for (const rel of ['../../v8/scenarios/list.tsx', '../../app/webinars/page.tsx', '../../app/templates/page.tsx']) {
      const source = read(rel)
      expect(source).not.toContain('>よく使う<')
      expect(source).not.toContain('>保存した条件<')
      expect(source).not.toMatch(/<span[^>]*>保存した検索<\/span>/)
    }
    expect(read('../../app/mileage/page.tsx')).not.toMatch(/rounded-full[^`]*rank\.rankName/)
  })
})
