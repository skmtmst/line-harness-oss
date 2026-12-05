"use client"

import ActionList from './action-list'
import { EntityPickerField } from './entity-picker'

type Effect = { kind: 'tag'; ids?: string[] }
/** 既存のタグの保存値に戻す。 */
export default function TapSideEffects({ tags, tagIds, onChange }: {
  tags: { id: string; name: string }[]; tagIds: string[]; score?: number | null; onChange: (next: { tagIds: string[]; scoreChange: number | null }) => void
}) {
  const value: Effect[] = tagIds.length ? [{ kind: 'tag' as const, ids: tagIds }] : []
  return <ActionList<Effect> value={value} idOf={item => item.kind} reorderable={false}
    titleOf={item => (item.ids ?? []).map(id => tags.find(tag => tag.id === id)?.name ?? '設定済みのタグ').join('・')}
    kindOf={() => 'タグを付ける'}
    onChange={next => onChange({ tagIds: next.find(item => item.kind === 'tag')?.ids ?? [], scoreChange: null })}
    choices={
      !tagIds.length ? [{ id: 'tag', label: 'タグを付ける', make: (): Effect => ({ kind: 'tag', ids: [] }), picker: { title: 'タグを選ぶ', items: tags, multiple: true, apply: (item: Effect, ids: string[]) => ({ ...item, ids }) } }] : []
    }
    renderEditor={(item, update) => <EntityPickerField label="タグを付ける" noun="タグ" items={tags} multiple value={item.ids ?? []} onChange={ids => update({ ...item, ids })} />} />
}
