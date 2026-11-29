import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCREENS = ['../restaurant/menu/edit.tsx', '../events/edit.tsx']
/* 作り手向けの言い回し（画面の作り方の指示）。利用者の説明には出さない。 */
const MAKER_WORDS = ['押せない形', '段は出さず', '行だけ出します', '店のとき']

const sideCards = (file: string) => [...readFileSync(join(HERE, file), 'utf8').matchAll(/<PaymentSideCard title="([^"]*)">([\s\S]*?)<\/PaymentSideCard>/g)].map((m) => `${m[1]} ${m[2]}`)

describe('お支払いの説明のカード', () => {
  it.each(SCREENS)('%s の説明は利用者に向けた文だけにする', (file) => {
    const cards = sideCards(file)
    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) for (const word of MAKER_WORDS) expect(card).not.toContain(word)
  })
  it.each(SCREENS)('%s はつないでいないときに出る案内の名前と、つないだ後にできることを書く', (file) => {
    const card = sideCards(file).find((text) => text.startsWith('お支払いをつないでいないとき'))
    expect(card).toContain('「お支払いをつなぐ」')
    expect(card).toContain('先払いを選べます')
  })
})
