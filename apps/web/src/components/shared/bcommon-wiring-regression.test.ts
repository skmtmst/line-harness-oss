// @vitest-environment happy-dom
import React from 'react'
import { readUiSource as readFileSync } from '../../../scripts/test-ui-source.mjs'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FolderPanel from './folder-panel'
import TagPill from './tag-pill'
import StatusBadge from './status-badge'
import { RowMenu } from './row-actions'
import { DataTable, TableHeadRow, Th } from './table'
import ListState from './list-state'
import BulkBar from './bulk-bar'
import Drawer from './drawer'

const read = (path: string) => readFileSync(`src/${path}`, 'utf8')

afterEach(cleanup)

describe('共通部品の配線と禁止スタイル契約', () => {
  it('自動応答の未接続つまみ・タグ編集の旧チェック・タグ各タブの独自ボタン上書きを残さない', () => {
    expect(read('components/auto-replies/inline-action-rows-v8.tsx')).not.toContain('<GripVertical')
    const editForm = read('v8/tag-edit/edit-form.tsx')
    expect(editForm).not.toContain('<SettingCheckbox')
    expect(editForm).not.toContain('h-7 w-12')
    expect(read('v8/tags/list.module.css')).not.toContain('button.menuButton')
    expect(read('v8/tags/fields-tab.tsx')).not.toContain('styles.stateCard')
    expect(read('v8/common-vars/list.tsx')).not.toContain('className={styles.bulkRow}')
    const drawerSrc = read('v8/affiliates/drawer.tsx')
    expect(drawerSrc).not.toContain('className={styles.drawer}')
    const drawerTag = drawerSrc.match(/<Drawer\b[^>]*>/)?.[0] ?? ''
    expect(drawerTag).not.toContain('designWidth=')
    for (const tab of ['fields-tab', 'marks-tab', 'searches-tab']) {
      const source = read(`v8/tags/${tab}.tsx`)
      expect(source).not.toContain('styles.menuButton')
      expect(source).not.toContain('styles.miniBadge')
    }
  })

  it('未分類フォルダ行・TagPill・StatusBadge・RowMenu・TableHeadRow・ListState・BulkBar・Drawerが共通部品として描画される', () => {
    const folderView = render(
      React.createElement(FolderPanel, {
        rows: [
          { id: 'all', label: 'すべて', kind: 'all', count: 2 },
          { id: 'unfiled', label: '未分類', kind: 'unfiled', count: 1 },
        ],
        activeId: 'all',
        onSelect: vi.fn(),
      }),
    )
    const unfiledBtn = screen.getByRole('button', { name: /未分類/ })
    expect(unfiledBtn.querySelector('svg')).not.toBeNull()
    expect(folderView.container.textContent).toContain('未分類')
    cleanup()

    const partsView = render(
      React.createElement('div', null,
        React.createElement(TagPill, { name: 'VIP' }),
        React.createElement(StatusBadge, { tone: 'ok' }, '公開中'),
        React.createElement(RowMenu, {
          size: 'row',
          label: '行の操作',
          items: [{ id: 'edit', label: '編集', onSelect: vi.fn() }],
        }),
        React.createElement(DataTable, null,
          React.createElement('thead', null,
            React.createElement(TableHeadRow, null, React.createElement(Th, null, '名前')),
          ),
        ),
        React.createElement(ListState, { kind: 'forbidden' }),
        React.createElement(ListState, { kind: 'empty', title: '空です' }),
        React.createElement(BulkBar, { count: 2, onClear: vi.fn() }, React.createElement('span', null, '操作')),
        React.createElement(Drawer, { open: true, width: 'editor', title: '紹介者の編集', onClose: vi.fn() }, '内容'),
      ),
    )
    expect(partsView.container.textContent).toContain('VIP')
    expect(partsView.container.textContent).toContain('公開中')
    expect(screen.getByRole('button', { name: '行の操作' })).toBeTruthy()
    expect(partsView.container.querySelector('[data-list-state="forbidden"]')).not.toBeNull()
    expect(partsView.container.querySelector('[data-list-state="empty"]')).not.toBeNull()
    expect(partsView.container.textContent).toContain('2件を選択中')
    expect(document.body.textContent).toContain('紹介者の編集')
  })

  it('小さい行のボタンはブラウザ既定の余白を足さない', () => {
    expect(read('components/shared/icon-button.module.css')).toMatch(/\.button\s*\{[^}]*padding: 0;/s)
  })
})
