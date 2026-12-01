import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..', '..')

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

describe('管理画面の緑は深い緑にそろえ、明るい緑をLINE専用以外に残さない', () => {
  it('シナリオ配信結果の到達率バーと未使用の旧LINE緑トークンに明るい緑を残さない', () => {
    const css = stripComments(readFileSync(join(SRC, 'app', 'globals.css'), 'utf8'))
    expect(css).not.toMatch(/--tpl-sc2-bar-fill:\s*#06c755/i)
    expect(css).not.toMatch(/--tpl-rs-line-green:\s*#06c755/i)
  })

  it('申込アカウント一覧の絞り込み枠に明るい緑を残さない', () => {
    const css = stripComments(readFileSync(join(SRC, 'v8', 'ops', 'applications.module.css'), 'utf8'))
    expect(css).not.toMatch(/#06c755/i)
  })
})
