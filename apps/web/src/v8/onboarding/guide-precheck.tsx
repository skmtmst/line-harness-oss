'use client'

import { useEffect, useRef, useState } from 'react'
import { SETUP_PRECHECK_QUESTIONS, type SetupPrecheckAnswers, type SetupPrecheckKey } from '@line-crm/shared'
import Dialog from '@/components/shared/dialog'
import HelpTip from '@/components/shared/help-tip'
import ListState from '@/components/shared/list-state'
import Notice from '@/components/shared/notice'
import RadioCard, { RadioCardGroup } from '@/components/shared/radio-card'
import { describeApiFailure } from '@/components/shared/api-error-message'
import { ApiError, api } from '@/lib/api'
import styles from './guide-precheck.module.css'

type Draft = Partial<Record<SetupPrecheckKey, boolean>>

/**
 * 事前確認（A01）。使うものを4つ聞き、店ごとに覚える。
 * 答えは、はじめにやることの手順と選択肢にだけ使う。左メニューや機能のオン・オフは変えない。
 */
export function GuidePrecheck({ accountId, confirmLabel = '保存して次へ', onClose, onSaved }: {
  accountId: string
  confirmLabel?: string
  /** ［キャンセル］・×・Esc。答えは残さない。 */
  onClose: () => void
  onSaved: (answers: SetupPrecheckAnswers) => void
}) {
  const alive = useRef(true)
  const [load, setLoad] = useState<{ status: 'loading' | 'ready' | 'error'; version: number; error: string }>({ status: 'loading', version: 0, error: '' })
  const [reloadKey, setReloadKey] = useState(0)
  const [draft, setDraft] = useState<Draft>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    let current = true
    setLoad({ status: 'loading', version: 0, error: '' })
    api.accountSettings.getSetupPrecheck(accountId).then(result => {
      if (!current) return
      if (!result.success) { setLoad({ status: 'error', version: 0, error: '答えを読み込めませんでした。もう一度お試しください。' }); return }
      setDraft(result.data.answers ?? {})
      setConflict(false)
      setError('')
      setLoad({ status: 'ready', version: result.data.version, error: '' })
    }).catch(caught => { if (current) setLoad({ status: 'error', version: 0, error: describeApiFailure(caught, '答えの読み込み') }) })
    return () => { current = false }
  }, [accountId, reloadKey])

  const answered = SETUP_PRECHECK_QUESTIONS.filter(question => typeof draft[question.key] === 'boolean').length
  const complete = answered === SETUP_PRECHECK_QUESTIONS.length

  async function save() {
    if (saving || !complete || conflict || load.status !== 'ready') return
    setSaving(true)
    setError('')
    try {
      const answers = draft as SetupPrecheckAnswers
      const result = await api.accountSettings.saveSetupPrecheck(accountId, answers, load.version)
      if (!result.success || !result.data) throw new Error('答えを保存できませんでした')
      if (alive.current) onSaved(result.data.answers)
    } catch (caught) {
      if (!alive.current) return
      setConflict(caught instanceof ApiError && caught.status === 409)
      setError(describeApiFailure(caught, '保存'))
    } finally {
      if (alive.current) setSaving(false)
    }
  }

  return (
    <Dialog open size="large" title="事前確認" busy={saving} onCancel={onClose} cancelLabel="キャンセル"
      confirmLabel={conflict ? '読み直す' : confirmLabel} busyLabel="保存しています…"
      confirmDisabled={!conflict && (load.status !== 'ready' || !complete)}
      confirmDisabledReason={load.status === 'ready' && !complete ? `あと${SETUP_PRECHECK_QUESTIONS.length - answered}つ答えると保存できます` : undefined}
      onConfirm={conflict ? () => setReloadKey(key => key + 1) : () => void save()}>
      {load.status === 'loading' ? <ListState kind="loading" /> : load.status === 'error'
        ? <ListState kind="error" description={load.error} onRetry={() => setReloadKey(key => key + 1)} />
        : <div className={styles.body} data-guide-precheck="">
          {error ? <Notice tone="danger" role="alert">{error}</Notice> : null}
          <p className={styles.lead}>使うものを教えてください
            <HelpTip label="事前確認の説明">答えに合わせて、このあとの手順と選べるものを出します。あとから 設定 › 機能設定 で変えられます。</HelpTip>
          </p>
          {SETUP_PRECHECK_QUESTIONS.map((question, index) => (
            <div key={question.key} className={styles.question}>
              <RadioCardGroup legend={`質問 ${index + 1}　${question.title}`} legendVisible columns={2} className={styles.choices}>
                {[{ value: true, title: question.yes }, { value: false, title: question.no }].map(choice => (
                  <RadioCard key={String(choice.value)} name={`setup-precheck-${question.key}`} value={String(choice.value)}
                    title={choice.title} height="fit" disabled={saving}
                    checked={draft[question.key] === choice.value}
                    onChange={() => setDraft(current => ({ ...current, [question.key]: choice.value }))} />
                ))}
              </RadioCardGroup>
            </div>
          ))}
        </div>}
    </Dialog>
  )
}
