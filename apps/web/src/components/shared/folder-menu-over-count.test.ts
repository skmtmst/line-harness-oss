import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('操作のあるフォルダ行を崩れ検査から識別できる', () => {
  const source = readFileSync(join(process.cwd(), 'src/components/shared/folder-panel.tsx'), 'utf8')
  expect(source).toMatch(/data-has-actions=\{hasActions \|\| undefined\}/)
})
