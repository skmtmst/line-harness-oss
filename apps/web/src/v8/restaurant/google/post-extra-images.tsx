'use client'

import { Plus } from 'lucide-react'
import Button from '@/components/shared/button'
import ReorderHandle, { useReorder } from '@/components/shared/reorder-handle'
import styles from './google.module.css'

/** 2枚目からの画像（Instagram にだけ出す）。mediaId は切り取った後、originalMediaId は切り取る前の画像。 */
export type PostExtraImage = { mediaId: string; originalMediaId: string | null; filename: string | null; url: string }

/** 1つの投稿に入れられる画像は、1枚目と合わせて10枚まで（Instagram の決まり）。 */
export const POST_IMAGE_MAX = 10

/**
 * 2枚目からの画像の並び。つまみで並べ替え、1枚ずつ切り取りを調整・外せる。
 * 端末の画像を選ぶ入口（ファイルを選ぶ窓）は画像の欄が持ち、ここからは開くだけ。登録メディアからは隣のボタンで足す。
 */
export function PostExtraImages({ images, busy, lockedReason, onAddFile, onMediaPick, onAdjust, onRemove, onReorder }: {
  images: PostExtraImage[]
  busy: boolean
  lockedReason?: string
  /** 端末の画像を選ぶ窓を開く。 */
  onAddFile: () => void
  onMediaPick: () => void
  onAdjust: (index: number) => void
  onRemove: (index: number) => void
  onReorder: (mediaIds: string[]) => void
}) {
  const reorder = useReorder({ items: images, idOf: (image) => image.mediaId, disabledReason: busy ? '処理が終わるまでお待ちください' : lockedReason ?? null, onReorder: ({ ids }) => onReorder(ids) })
  const total = images.length + 1
  const full = total >= POST_IMAGE_MAX
  return <div className={styles.postExtraImages} data-post-extra-images>
    {images.length ? <ul className={styles.postExtraList} aria-label="2枚目からの画像">
      {reorder.shown.map((image) => {
        const index = images.findIndex((item) => item.mediaId === image.mediaId)
        const label = `${index + 2}枚目`
        return <li key={image.mediaId} className={styles.postExtraRow} {...reorder.rowProps(image.mediaId)}>
          <ReorderHandle label={label} {...reorder.handleProps(image.mediaId)} {...reorder.handle(image.mediaId)} />
          <div className={styles.postExtraThumb}><img src={image.url} alt={`${label}の投稿画像`} title={image.filename ?? undefined} /></div>
          <span className={styles.postExtraName}><strong>{label}</strong><small>Instagram</small></span>
          <span className={styles.platformImageLinks}>
            <Button variant="text" lockedReason={lockedReason} onClick={() => onAdjust(index)} disabled={busy} aria-label={`${label}の切り取りを調整`}>切り取りを調整</Button>
            <Button variant="text" lockedReason={lockedReason} onClick={() => onRemove(index)} disabled={busy} aria-label={`${label}を外す`}>外す</Button>
          </span>
        </li>
      })}
    </ul> : null}
    <div className={styles.postExtraFoot}>
      <span className={styles.postExtraCount}>{`${total} / ${POST_IMAGE_MAX}枚`}</span>
      {full ? null : <span className={styles.platformImageLinks}>
        <Button variant="text" lockedReason={lockedReason} onClick={onAddFile} disabled={busy}><Plus size={16} aria-hidden="true" />画像を追加する</Button>
        <Button variant="text" lockedReason={lockedReason} onClick={onMediaPick} disabled={busy}>登録メディアから追加する</Button>
      </span>}
    </div>
  </div>
}
