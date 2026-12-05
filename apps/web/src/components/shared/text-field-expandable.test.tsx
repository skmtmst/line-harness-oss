// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { TextArea } from './text-field'

afterEach(cleanup)

test('expandable の複数行入力は既定1行の印を持ち、入力有無を data-filled で切り替える', () => {
  render(<TextArea aria-label="社内メモ" size="expandable" rows={1} placeholder="友だちには表示されません" />)
  const area = screen.getByLabelText('社内メモ') as HTMLTextAreaElement
  expect(area.hasAttribute('data-expandable')).toBe(true)
  expect(area.hasAttribute('data-filled')).toBe(false)
  fireEvent.change(area, { target: { value: 'メモ内容' } })
  expect(area.hasAttribute('data-filled')).toBe(true)
  fireEvent.change(area, { target: { value: '' } })
  expect(area.hasAttribute('data-filled')).toBe(false)
})
