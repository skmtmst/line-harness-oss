import { Check } from 'lucide-react'
import Button from '@/components/shared/button'
import Card from '@/components/shared/card'
import Checkbox from '@/components/shared/checkbox'
import Notice from '@/components/shared/notice'
import RadioCard, { RadioCardGroup } from '@/components/shared/radio-card'
import { SaveErrorField } from '@/components/shared/save-form-errors'
import {
  PRECHECK_CHOICES, PRECHECK_RESULT, PRECHECK_TITLES, precheckNote, precheckVisible,
  type PrecheckAnswers, type PrecheckAt, type PrecheckKey,
} from './precheck'
import styles from './register.module.css'

/*
 * ①事前確認の描画だけ。状態は持たず、register.tsx から受け取って出す。
 * 1ページに質問を上から積み、答えると次の質問が下に出る。答え終えた質問も残り、その場で選び直せる。
 */
export default function Step1Precheck({
  draftRestored, onCloseDraftNotice, precheckAt, precheck, onAnswer, acks, onToggleAck,
}: {
  draftRestored: boolean
  onCloseDraftNotice: () => void
  precheckAt: PrecheckAt
  precheck: PrecheckAnswers
  onAnswer: (key: PrecheckKey, value: string) => void
  acks: Record<string, boolean>
  onToggleAck: (key: string, next: boolean) => void
}) {
  const visible = precheckVisible(precheckAt, precheck)
  return (
    <div className={styles.precheckColumn} data-design-node="p6zMkA">
      {draftRestored && (
        <Notice tone="info" message="保存した入力があります。事前確認から始めます。チャネルシークレットは入れ直してください。" onClose={onCloseDraftNotice} />
      )}
      {visible.map((key, index) => {
        const note = precheckNote(key, precheck)
        return (
          <Card key={key} surface="standard" layout="vertical" contentPadding="var(--tpl-htn-panel-pad)" gap="var(--tpl-htn-panel-gap)" className={styles.panel} aria-label={PRECHECK_TITLES[key]}>
            <p className={styles.subBadge}>質問 {index + 1}</p>
            <h2 data-step-heading={key === precheckAt ? '' : undefined} tabIndex={-1} className={styles.panelTitle}>{PRECHECK_TITLES[key]}</h2>
            <RadioCardGroup legend={PRECHECK_TITLES[key]} columns={PRECHECK_CHOICES[key].length === 3 ? 3 : 2}>
              {PRECHECK_CHOICES[key].map((choice) => (
                <RadioCard
                  key={choice.value} name={`precheck-${key}`} value={choice.value}
                  title={choice.title} height="fit"
                  checked={precheck[key] === choice.value}
                  onChange={() => onAnswer(key, choice.value)}
                  onClick={precheck[key] === choice.value ? () => onAnswer(key, choice.value) : undefined}
                />
              ))}
            </RadioCardGroup>
            {note && <p className={styles.precheckLead}>{note.body}</p>}
            {note?.ack && (
              <div className={styles.precheckAckRow}>
                <SaveErrorField names={[note.ack.key]}><Checkbox checked={Boolean(acks[note.ack.key])} onCheckedChange={(next) => onToggleAck(note.ack!.key, next)}>{note.ack.label}</Checkbox></SaveErrorField>
                {note.link && <Button variant="text" size="inline" external={note.link.external} href={note.link.href}>{note.link.label}</Button>}
              </div>
            )}
            {note && !note.ack && note.link && (
              <div><Button external={note.link.external} href={note.link.href}>{note.link.label}</Button></div>
            )}
          </Card>
        )
      })}
      {precheckAt === 'done' && (
        <Card layout="vertical" surface="muted" contentPadding="var(--tpl-htn-panel-pad)" gap="var(--tpl-htn6-ack-gap)" aria-label="つなぐ前に知っておくこと">
          <h2 data-step-heading tabIndex={-1} className={styles.panelTitle}>つなぐ前に知っておくこと</h2>
          {PRECHECK_RESULT.map((item) => (
            <div key={item} className={styles.precheckResultItem}>
              <span className={styles.precheckResultMark} aria-hidden="true"><Check size={16} /></span>
              <p className={styles.precheckResultBody}>{item}</p>
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
