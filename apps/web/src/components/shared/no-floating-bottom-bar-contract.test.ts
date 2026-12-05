import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

/**
 * 画面の下に浮く配置（position: sticky/fixed + bottom）を許可する例外一覧。
 * 例外は「窓（Dialog）・右の欄（Drawer）」「受信箱の入力欄（composer）」
 * 「まとめて選んだときの一括バー」「スマホ専用画面」「通知トースト」に限る。
 */
const ALLOWED_CSS_BOTTOM_FLOAT: Record<string, { selector: RegExp; reason: string }> = {
  // まとめて選んだときの一括バー（4ファイル）
  'components/shared/bulk-bar.module.css': { selector: /^\.bar\b/, reason: 'まとめて選んだときの一括バー（共通 BulkBar）' },
  'app/reminders/list-v8.module.css': { selector: /^\.bulkRow\b/, reason: 'まとめて選んだときの一括バー（リマインダ一覧 .bulkRow）' },
  'v8/scenarios/list.module.css': { selector: /^\.bulkRow\b/, reason: 'まとめて選んだときの一括バー（シナリオ一覧 .bulkRow）' },
  'v8/auto-replies/list.module.css': { selector: /^\.bulkRow\b/, reason: 'まとめて選んだときの一括バー（自動応答一覧 .bulkRow）' },
  // 窓・右の欄（Drawer）の外枠位置指定
  'components/shared/detail-panel.module.css': { selector: /^\.panel\b/, reason: '右の欄（DetailPanel / Drawer）の外枠の固定配置' },
  'v8/affiliates/affiliate-drawer.module.css': { selector: /^\.drawer\b/, reason: '右の欄（紹介者 Drawer）の外枠の固定配置' },
  'components/templates/page-templates.module.css': { selector: /\.inboxSummaryPane:not\(\[data-wide\]\)/, reason: '受信箱の狭い幅で右欄を重ねるオーバーレイ（.inboxSummaryPane）' },
  // スマホ専用 /m の入力欄・下部タブ
  'components/templates/mobile-frame.module.css': { selector: /^\.(footer|tabs)\b/, reason: 'スマホ専用画面（/m）の返信入力欄（.footer）と下部メニュータブ（.tabs）' },
  // 右下の自動消去トースト通知
  'components/shared/toast.module.css': { selector: /^\.host\b/, reason: '保存完了などを知らせる右下の自動消去トースト通知' },
}

const ALLOWED_TSX_BOTTOM_FLOAT: Record<string, string> = {
  // 窓（Dialog）の中の下のボタンの帯
  'components/accounts/account-edit-modal.tsx': '窓（role="dialog"）の中の下の保存・キャンセル帯',
  // 受信箱の入力欄（composer）
  'components/support/email-thread.tsx': '受信箱の返信入力欄（data-inbox-v4="composer"）',
}

function* walkSourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      yield* walkSourceFiles(full)
    } else if (/\.(css|tsx|ts)$/.test(entry.name) && !entry.name.includes('.test.') && !entry.name.includes('.spec.')) {
      yield full
    }
  }
}

function stripCssComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** CSS ブロック単位で position: sticky/fixed と bottom（auto 以外）の組み合わせを検出する。 */
function findCssBottomFloats(css: string): Array<{ selector: string; summary: string }> {
  const cleaned = stripCssComments(css)
  const matches: Array<{ selector: string; summary: string }> = []
  const rulePattern = /([^{}]+)\{([^{}]+)\}/g
  for (const match of cleaned.matchAll(rulePattern)) {
    const selector = match[1].trim().replace(/\s+/g, ' ')
    const body = match[2]
    if (!/position\s*:\s*(sticky|fixed)\b/.test(body)) continue
    const bottomMatch = body.match(/(?:^|[;\s])bottom\s*:\s*([^;]+)/)
    if (!bottomMatch) continue
    if (/^auto\b/i.test(bottomMatch[1].trim())) continue
    matches.push({ selector, summary: `${selector} { position: sticky/fixed; bottom: ${bottomMatch[1].trim()} }` })
  }
  return matches
}

/** TSX/TS 内で sticky/fixed と bottom-* を同時に使う箇所を検出する。 */
function findTsxBottomFloats(source: string): string[] {
  const lines = source.split('\n')
  const matches: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const hasTailwindStickyBottom = /\b(sticky|fixed)\b/.test(line) && /\bbottom-(?!auto\b)[\w[\]-]+/.test(line)
    const hasInlineBottomFloat = /position\s*:\s*['"](sticky|fixed)['"]/.test(line) && /\bbottom\s*:/.test(line)
    if (hasTailwindStickyBottom || hasInlineBottomFloat) {
      matches.push(`L${i + 1}: ${line.trim()}`)
    }
  }
  return matches
}

describe('画面の下に浮く操作帯を禁止する契約', () => {
  it('共通 StickyBar（sticky-bar.module.css）に position: sticky / fixed を持たせない', () => {
    const css = stripCssComments(readFileSync(join(SRC, 'components/shared/sticky-bar.module.css'), 'utf8'))
    expect(css).not.toMatch(/position\s*:\s*(sticky|fixed)\b/)
  })

  it('ページ型（page-templates / app-shell）に viewport 固定の下部操作帯ルールを残さない', () => {
    const tplCss = stripCssComments(readFileSync(join(SRC, 'components/templates/page-templates.module.css'), 'utf8'))
    const shellCss = stripCssComments(readFileSync(join(SRC, 'components/app-shell.module.css'), 'utf8'))
    expect(tplCss).not.toContain("data-footer-placement='floating'")
    expect(tplCss).not.toMatch(/\[data-page-template='wizard'\]\[data-has-footer\]/)
    expect(tplCss).not.toMatch(/\[data-standalone\]\[data-has-footer\]\[data-frame-height='viewport'\]/)
    expect(shellCss).not.toMatch(/\[data-standalone\]\[data-has-footer\]\[data-frame-height='viewport'\]/)
  })

  it('CSS で position: sticky/fixed + bottom を使う箇所は明示した例外一覧に限る', () => {
    const unexpected: string[] = []
    for (const full of walkSourceFiles(SRC)) {
      if (!full.endsWith('.css')) continue
      const rel = relative(SRC, full).replace(/\\/g, '/')
      const hits = findCssBottomFloats(readFileSync(full, 'utf8'))
      const allowed = ALLOWED_CSS_BOTTOM_FLOAT[rel]
      for (const hit of hits) {
        if (!allowed || !allowed.selector.test(hit.selector)) {
          unexpected.push(`${rel}: ${hit.summary}`)
        }
      }
    }
    expect(
      unexpected,
      '画面の下に浮く CSS が新しく見つかりました。ページ末尾（position: static）に置くか、正当な例外なら理由を書いて ALLOWED_CSS_BOTTOM_FLOAT へ登録してください',
    ).toEqual([])
  })

  it('TSX/TS で sticky/fixed + bottom-* を使う箇所は明示した例外一覧に限る', () => {
    const unexpected: string[] = []
    for (const full of walkSourceFiles(SRC)) {
      if (full.endsWith('.css')) continue
      const rel = relative(SRC, full).replace(/\\/g, '/')
      const hits = findTsxBottomFloats(readFileSync(full, 'utf8'))
      if (hits.length > 0 && !(rel in ALLOWED_TSX_BOTTOM_FLOAT)) {
        unexpected.push(`${rel}: ${hits.join(' | ')}`)
      }
    }
    expect(
      unexpected,
      '画面の下に浮くクラスが新しく見つかりました。ページ末尾へ置くか、正当な例外なら理由を書いて ALLOWED_TSX_BOTTOM_FLOAT へ登録してください',
    ).toEqual([])
  })
})
