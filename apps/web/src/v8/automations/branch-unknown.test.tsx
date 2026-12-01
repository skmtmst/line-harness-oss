// @vitest-environment happy-dom
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BranchEditors, { updateBranchStep } from './branch-editor'
import type { CommonActionResources, CommonActionStep } from '@/lib/api'

afterEach(cleanup)

const resources = { tags: [], commonActions: [], scenarios: [], templates: [], webhooks: [], richMenus: [] } as unknown as CommonActionResources

describe('分岐内の未知の手順', () => {
  it.each(['future_step', 'toString', 'constructor', '__proto__'])('%s を表示し、別の編集でも保存値を保つ', (type) => {
    const unknown = { id: 'unknown', type, params: { future: { value: 42 } }, onFailure: 'stop' }
    const branch = { id: 'branch', type: 'branch', params: { condition: { operator: 'AND', rules: [{ type: 'tag_exists', value: '' }] }, then: [unknown], else: [unknown] }, onFailure: 'stop' } as unknown as CommonActionStep
    const onUpdate = vi.fn()
    render(<BranchEditors steps={[branch]} resources={resources} onUpdate={onUpdate} onRemove={vi.fn()} />)
    expect(screen.getAllByText(/この手順の種類は表示できません/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: '条件を足す' }))
    const updated = updateBranchStep(branch, onUpdate.mock.calls[0][1])
    expect(updated.params.then).toEqual([unknown])
    expect(updated.params.else).toEqual([unknown])
  })
})
