import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { findBareParagraphs, findBareParagraphsInSource, unexpectedParagraphs, type BareParagraphException } from '../../../../scripts/structure/bare-paragraph.mjs'

const baselinePath = fileURLToPath(new URL('../../../../scripts/structure/bare-paragraph-baseline.json', import.meta.url))
const baselineBytes = readFileSync(baselinePath)
const baseline = JSON.parse(baselineBytes.toString()) as BareParagraphException[]

describe('段落の文字サイズ', () => {
  it('既存の確認待ち一覧を無断で増やさない', () => {
    expect(createHash('sha256').update(baselineBytes).digest('hex')).toBe('7879bcd134515ab634a6f112785dd032ba6194366025adc7c92b982f106d301c')
    expect(baseline.every(item => item.reason.trim())).toBe(true)
  })

  it('文字の大きさを決めない className だけの段落を見つける', () => {
    const sample = `
      import styles from './sample.module.css'
      const plain = 'spacing mt-2'
      const sized = 'mt-1 text-caption'
      export function Sample({ ok }: { ok: boolean }) {
        return <>
          <p>素の段落</p>
          <p className="spacing">余白だけ</p>
          <p className="mt-1 font-bold text-danger">色と太字だけ</p>
          <p className={plain}>変数が余白だけ</p>
          <p className={ok ? 'text-body' : 'spacing'}>片側だけサイズなし</p>
          <p className="text-body">本文サイズあり</p>
          <p className="mt-1 text-caption">補足サイズあり</p>
          <p className={sized}>変数にサイズあり</p>
          <p className={styles.note}>CSSモジュール</p>
          <p className="sr-only">読み上げ専用</p>
        </>
      }
    `
    const hits = findBareParagraphsInSource(sample, 'sample.tsx')
    expect(hits.map(hit => hit.line)).toEqual([7, 8, 9, 10, 11])
  })

  it('文字サイズの指定がない段落を新しく足さない', () => {
    const found = findBareParagraphs()
    const unexpected = unexpectedParagraphs(found, baseline)
    expect(unexpected, '新しい段落に文字サイズを指定してください').toEqual([])
    expect(found.length, '直した段落を確認待ち一覧から外してください').toBe(baseline.reduce((sum, item) => sum + item.count, 0))
  })
})
