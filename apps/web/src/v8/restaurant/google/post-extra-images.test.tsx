// @vitest-environment happy-dom
import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { POST_IMAGE_MAX, PostExtraImages, type PostExtraImage } from './post-extra-images'

afterEach(() => cleanup())

const image = (n: number): PostExtraImage => ({ mediaId: `m-${n}`, originalMediaId: null, filename: `photo-${n}.jpg`, url: `https://example.test/${n}.jpg` })

function open(images: PostExtraImage[], props: Partial<React.ComponentProps<typeof PostExtraImages>> = {}) {
  const handlers = { onAddFile: vi.fn(), onMediaPick: vi.fn(), onAdjust: vi.fn(), onRemove: vi.fn(), onReorder: vi.fn() }
  render(<PostExtraImages images={images} busy={false} {...handlers} {...props} />)
  return handlers
}

describe('2枚目からの画像の並び', () => {
  it('1枚目と合わせた枚数を出し、何枚目か・出る先・切り取りを調整・外すを1行ずつ並べる', () => {
    const handlers = open([image(1), image(2)])
    expect(screen.getByText(`3 / ${POST_IMAGE_MAX}枚`)).toBeTruthy()
    const rows = within(screen.getByRole('list', { name: '2枚目からの画像' })).getAllByRole('listitem')
    expect(rows.map((row) => row.querySelector('strong')?.textContent)).toEqual(['2枚目', '3枚目'])
    expect(rows.every((row) => row.textContent?.includes('Instagram'))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '3枚目の切り取りを調整' }))
    expect(handlers.onAdjust).toHaveBeenCalledWith(1)
    fireEvent.click(screen.getByRole('button', { name: '2枚目を外す' }))
    expect(handlers.onRemove).toHaveBeenCalledWith(0)
  })

  it('まだ無いときは枚数と足す入口だけを出す。登録メディアからも足せる', () => {
    const handlers = open([])
    expect(screen.getByText(`1 / ${POST_IMAGE_MAX}枚`)).toBeTruthy()
    expect(screen.queryByRole('list', { name: '2枚目からの画像' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '登録メディアから追加する' }))
    expect(handlers.onMediaPick).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /画像を追加する/ }))
    expect(handlers.onAddFile).toHaveBeenCalledTimes(1)
  })

  it('10枚そろったら、足す入口を出さない', () => {
    open(Array.from({ length: POST_IMAGE_MAX - 1 }, (_, index) => image(index + 1)))
    expect(screen.getByText(`${POST_IMAGE_MAX} / ${POST_IMAGE_MAX}枚`)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /追加する/ })).toBeNull()
  })

  it('処理中は押せない', () => {
    open([image(1)], { busy: true })
    expect((screen.getByRole('button', { name: '2枚目を外す' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /画像を追加する/ }) as HTMLButtonElement).disabled).toBe(true)
  })
})
