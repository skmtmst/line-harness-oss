import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('撮影用の固定データは実在の店に見える旧名称を使わない', () => {
  const roots = process.env.VISUAL_QA_FIXTURE_ROOT ? [process.env.VISUAL_QA_FIXTURE_ROOT] : [fileURLToPath(new URL('.', import.meta.url)), fileURLToPath(new URL('../../apps/liff/scripts/', import.meta.url))]
  const files = roots.flatMap(root => readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(mjs|json)$/.test(entry.name))
    .map(entry => join(entry.parentPath, entry.name)))
  const oldNames = [/然-NEN-TEST/, /然[\s-]*(?:NEN[\s-]*)?渋谷/]
  const matches = files.flatMap(path => oldNames.flatMap(pattern => {
    const match = readFileSync(path, 'utf8').match(pattern)
    return match ? [`${path}: ${match[0]}`] : []
  }))
  expect(matches).toEqual([])
})
