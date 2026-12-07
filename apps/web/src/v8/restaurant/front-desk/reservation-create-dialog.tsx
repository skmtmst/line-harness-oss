'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { normalizePhone, phoneProblem, type RestaurantOpeningDay } from '@line-crm/shared'
import { describeApiFailure } from '@/components/shared/api-error-message'
import Button from '@/components/shared/button'
import DateField from '@/components/shared/date-field'
import { TimeField } from '@/components/shared/date-time-field'
import Dialog from '@/components/shared/dialog'
import { Field, FieldError } from '@/components/shared/form-controls'
import FriendMatchRow from '@/components/shared/friend-match-row'
import NumberField from '@/components/shared/number-field'
import { PERMISSION_LOCK_REASON } from '@/components/shared/permission-lock'
import { SaveErrorField, SaveErrorScope, useSaveFormErrors } from '@/components/shared/save-form-errors'
import SegmentedControl from '@/components/shared/segmented'
import Select, { type SelectOption } from '@/components/shared/select'
import { TextField } from '@/components/shared/text-field'
import Toggle from '@/components/shared/toggle'
import { compareRestaurantTables } from '@/lib/restaurant-table-order'
import { restaurantTestApi, type RestaurantReservation, type RestaurantTable } from '@/lib/restaurant-test-api'
import { useFormErrors } from '@/lib/use-form-errors'
import { DialogNote } from '../booking-kit/parts'
import { phoneReservationFailure } from '../booking-kit/phone-error'
import { phoneReservationInputReason } from '../booking-kit/phone-required'
import { tableCapacityReason, type RestaurantTableDefinition } from '../booking-kit/table-definition'
import styles from './front-desk.module.css'
import { STAY_MINUTES, freeTables, openTimes, startOf, tableNote, toYmd } from './slots'
import { WALK_IN_NOTE } from './walk-in'

/*
 * ★V8 飲食店の共通「予約を入れる」ダイアログ（幅 560）。
 * 予約台帳の主ボタン・時間×卓の空きマス・飲食店ダッシュボードから同じ窓を開き、
 * 経路（電話／来店（ウォークイン）／その他）・日時・人数・卓・名前・電話番号を1画面で入れて保存する。
 */

export type ReservationRoute = 'phone' | 'walk_in' | 'other'

export type ReservationCreatePreset = {
  date?: string
  time?: string
  tableId?: string
  route?: ReservationRoute
}

export type ReservationCreateSubmitInput = {
  storeId: string
  source: 'phone' | 'manual'
  customerName: string
  customerPhone: string | null
  lineUid: string | null
  guestCount: number
  startsAt: string
  endsAt: string
  tableId: string | null
  note: string | null
  notifyLine: boolean
}

export type ReservationCreateResult = {
  lineFailed: boolean
}

type MatchedFriend = { name: string; phone: string; lineUid: string }

const MAX_GUESTS = 100
const ROUTE_OPTIONS: { value: ReservationRoute; label: string }[] = [
  { value: 'phone', label: '電話' },
  { value: 'walk_in', label: '来店（ウォークイン）' },
  { value: 'other', label: 'その他' },
]

function parseGuestCount(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  if (!Number.isInteger(value) || value < 1 || value > MAX_GUESTS) return null
  return value
}

function defaultGuestsForTable(tables: RestaurantTable[], selectedTableId?: string): string {
  if (!selectedTableId || selectedTableId === 'auto') return '2'
  const found = tables.find((t) => t.id === selectedTableId)
  if (!found) return '2'
  const min = Number.isFinite(found.min_capacity) && found.min_capacity > 0 ? Math.trunc(found.min_capacity) : 1
  const max = Number.isFinite(found.max_capacity) && found.max_capacity >= min ? Math.trunc(found.max_capacity) : MAX_GUESTS
  return String(Math.min(Math.max(2, min), max))
}

export default function ReservationCreateDialog({
  open,
  accountId,
  storeId,
  storeName,
  staffRole,
  lockedReason,
  tableDefinition,
  tables,
  preset,
  busy: externalBusy = false,
  onClose,
  onSaved,
  onSubmit,
}: {
  open: boolean
  accountId: string
  storeId: string
  storeName?: string
  staffRole?: string | null
  lockedReason?: string
  tableDefinition?: RestaurantTableDefinition
  tables: RestaurantTable[]
  preset?: ReservationCreatePreset | null
  busy?: boolean
  onClose: () => void
  onSaved?: (result: ReservationCreateResult) => void
  onSubmit?: (input: ReservationCreateSubmitInput) => Promise<ReservationCreateResult>
}) {
  const canConfigure = staffRole === 'owner' || staffRole === 'admin'
  const canWrite = (canConfigure || staffRole === 'staff') && !lockedReason
  const effectiveLock = lockedReason ?? (staffRole !== null && staffRole !== undefined && !(canConfigure || staffRole === 'staff') ? PERMISSION_LOCK_REASON.viewer : undefined)
  const hoursHref = '/restaurant-test/google?tab=hours'
  const saveErrors = useSaveFormErrors()

  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!open) return
    const refresh = () => setNow(new Date())
    refresh()
    const timer = setInterval(refresh, 30_000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [open])

  const [route, setRoute] = useState<ReservationRoute>('phone')
  const [date, setDate] = useState(() => preset?.date || toYmd(new Date()))
  const [time, setTime] = useState(() => preset?.time || '')
  const [timeTouched, setTimeTouched] = useState(() => Boolean(preset?.time))
  const [autoTime, setAutoTime] = useState('')
  const [guestsInput, setGuestsInput] = useState(() => defaultGuestsForTable(tables, preset?.tableId))
  const [tableId, setTableId] = useState(() => preset?.tableId || 'auto')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [friends, setFriends] = useState<MatchedFriend[]>([])
  const [friend, setFriend] = useState<MatchedFriend | null>(null)
  const [notifyTarget, setNotifyTarget] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const busy = externalBusy || submitting

  const initialRef = useRef({
    route: 'phone' as ReservationRoute,
    date: '',
    time: '',
    guestsInput: '2',
    tableId: 'auto',
  })

  const submitSessionRef = useRef(0)
  useEffect(() => {
    submitSessionRef.current += 1
    setNotifyTarget(null)
  }, [open, accountId, storeId])

  const notifyKey = JSON.stringify([accountId, storeId, route, friend?.lineUid])
  const canOfferLineNotice = Boolean(friend?.lineUid) && route !== 'walk_in'
  const notify = canOfferLineNotice && notifyTarget === notifyKey
  const setNotify = (next: boolean) => setNotifyTarget(next ? notifyKey : null)

  const [hoursAttempt, setHoursAttempt] = useState(0)
  const [dayAttempt, setDayAttempt] = useState(0)
  const [hoursFailure, setHoursFailure] = useState('')
  const [dayFailure, setDayFailure] = useState('')
  const scopeKey = JSON.stringify([accountId, storeId, date])
  const [hoursData, setHoursData] = useState<{ key: string; hours: RestaurantOpeningDay[] | null } | null>(null)
  const hoursReady = Boolean(open && accountId && storeId && date && hoursData?.key === scopeKey)
  const hours = hoursReady ? hoursData!.hours : null
  const [dayData, setDayData] = useState<{ key: string; rows: RestaurantReservation[] } | null>(null)
  const dayReady = Boolean(open && accountId && storeId && date && dayData?.key === scopeKey)
  const dayRows = useMemo(() => (dayReady && dayData ? dayData.rows : []), [dayReady, dayData])

  const parsedGuests = parseGuestCount(guestsInput)
  const rawNumericGuests = /^\d+$/.test(guestsInput.trim()) ? Number(guestsInput.trim()) : 0
  const capacityGuests = parsedGuests ?? (rawNumericGuests > 0 ? rawNumericGuests : 2)
  const capacityReason = tableCapacityReason(tableDefinition, accountId, storeId, tables, capacityGuests)

  const fields = useFormErrors()

  const presetKey = JSON.stringify([preset?.date ?? '', preset?.time ?? '', preset?.tableId ?? '', preset?.route ?? ''])
  useEffect(() => {
    if (!open) return
    const currentToday = toYmd(new Date())
    const nextRoute: ReservationRoute = preset?.route ?? 'phone'
    const nextDate = preset?.date || currentToday
    const nextTime = preset?.time || ''
    const nextTableId = preset?.tableId || 'auto'
    const nextGuests = defaultGuestsForTable(tables, preset?.tableId)
    fields.reset()
    saveErrors.reset()
    setNow(new Date())
    setRoute(nextRoute)
    setDate(nextDate)
    setTime(nextTime)
    setTimeTouched(Boolean(nextTime))
    setAutoTime('')
    setGuestsInput(nextGuests)
    setTableId(nextTableId)
    setName('')
    setPhone('')
    setFriends([])
    setFriend(null)
    setNotifyTarget(null)
    setError('')
    initialRef.current = {
      route: nextRoute,
      date: nextDate,
      time: nextTime,
      guestsInput: nextGuests,
      tableId: nextTableId,
    }
  }, [open, accountId, storeId, presetKey]) // eslint-disable-line react-hooks/exhaustive-deps -- 開いた時点と店舗切替で初期化する

  useEffect(() => {
    let current = true
    setHoursData(null)
    setHoursFailure('')
    if (!open || !accountId || !storeId || !date) return
    void restaurantTestApi.openingHours(accountId, storeId, date)
      .then((res) => {
        if (!current) return
        if (res.data.hours === undefined) setHoursFailure(scopeKey)
        else setHoursData({ key: scopeKey, hours: res.data.hours })
      })
      .catch(() => {
        if (current) setHoursFailure(scopeKey)
      })
    return () => { current = false }
  }, [open, accountId, storeId, date, scopeKey, hoursAttempt])

  useEffect(() => {
    let current = true
    setDayData(null)
    setDayFailure('')
    if (!open || !accountId || !storeId || !date) return
    void restaurantTestApi.reservationsDay(accountId, storeId, date)
      .then((res) => {
        if (!current) return
        setDayData({ key: scopeKey, rows: Array.isArray(res.data?.reservations) ? res.data.reservations : [] })
      })
      .catch(() => {
        if (current) setDayFailure(scopeKey)
      })
    return () => { current = false }
  }, [open, accountId, storeId, date, scopeKey, dayAttempt])

  useEffect(() => {
    let current = true
    const digits = normalizePhone(phone)
    setFriends([])
    if (!open || !accountId || !storeId || digits.length < 4) return
    const timer = setTimeout(() => {
      void restaurantTestApi.customerSearch(accountId, storeId, digits)
        .then((res) => {
          if (!current) return
          setFriends(res.data.filter((c) => c.lineUid).map((c) => ({ name: c.name, phone: c.phone || '', lineUid: c.lineUid || '' })))
        })
        .catch(() => { /* 候補が取れないときは手入力のままにする */ })
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [open, accountId, storeId, phone])

  const availableSlots = useMemo(() => (date && hours ? openTimes(date, hours, now) : []), [date, hours, now])
  const [hoursYear, hoursMonth, hoursDay] = date.split('-').map(Number)
  const hoursWeekday = hoursYear && hoursMonth && hoursDay ? new Date(Date.UTC(hoursYear, hoursMonth - 1, hoursDay)).getUTCDay() : -1
  const closedDay = Boolean(hours && hoursWeekday >= 0 && !hours.find((d) => d.weekday === hoursWeekday)?.periods.length)

  /* 時刻が指定されていない状態で開いた時は、営業時間と予約が読めた時点で最初の空き枠を初期値に入れる。 */
  useEffect(() => {
    if (!open || timeTouched || !hours || !dayReady || availableSlots.length === 0) return
    const guestForPick = parsedGuests ?? 2
    const firstFree = availableSlots.find((slot) => freeTables(tables, guestForPick, startOf(date, slot), dayRows).length > 0) ?? availableSlots[0] ?? ''
    if (firstFree && firstFree !== time) {
      setTime(firstFree)
      setAutoTime(firstFree)
    }
  }, [open, timeTouched, hours, dayReady, availableSlots, parsedGuests, tables, date, dayRows, time])

  const candidates = useMemo(
    () => (time && date && parsedGuests ? freeTables(tables, parsedGuests, startOf(date, time), dayRows) : []),
    [tables, parsedGuests, time, date, dayRows],
  )

  const sortedCandidates = useMemo(() => [...candidates].sort(compareRestaurantTables), [candidates])
  const activeSortedTables = useMemo(() => tables.filter((t) => t.is_active).sort(compareRestaurantTables), [tables])
  const explicitTable = tableId !== 'auto' ? tables.find((t) => t.id === tableId) ?? null : null
  const explicitTableValid = Boolean(explicitTable && candidates.some((t) => t.id === explicitTable.id))
  const chosenTable = tableId === 'auto'
    ? candidates[0] ?? null
    : explicitTableValid
      ? explicitTable
      : null

  const tableOptions = useMemo<SelectOption[]>(() => {
    const base: SelectOption[] = [{ value: 'auto', label: '自動で入れる（空いている卓）' }]
    const list = time && date && dayReady && parsedGuests ? sortedCandidates : activeSortedTables
    const seen = new Set<string>(['auto'])
    for (const item of list) {
      seen.add(item.id)
      base.push({ value: item.id, label: `${item.code}（${tableNote(item)}）` })
    }
    if (tableId !== 'auto' && !seen.has(tableId)) {
      const missing = tables.find((t) => t.id === tableId)
      base.push({
        value: tableId,
        label: missing ? `${missing.code}（${tableNote(missing)}・この時間は選べません）` : `${tableId}（この時間は選べません）`,
      })
    }
    return base
  }, [time, date, dayReady, parsedGuests, sortedCandidates, activeSortedTables, tableId, tables])

  const validTime = Boolean(date && time && hours && openTimes(date, hours, now).includes(time))

  fields.define('date', '日にち', () => (date ? null : '日にちを選んでください。'), { required: true })
  fields.define('time', '時間', () => {
    if (!date) return null
    if (!time) return '時間を選んでください。'
    if (hours && !validTime) return '営業時間内の時間を選んでください。'
    if (dayReady && parsedGuests && tableId === 'auto' && candidates.length === 0) {
      return 'この時間に人数が入る空いた卓がありません。時間か人数を変えてください。'
    }
    return null
  }, { required: true })
  fields.define('guests', '人数', () => {
    if (!guestsInput.trim()) return '人数を入れてください。'
    if (parsedGuests === null) return `1〜${MAX_GUESTS}名の整数で入れてください。`
    return null
  }, { required: true })
  fields.define('table', '卓', () => {
    if (tableId === 'auto' || !dayReady || !time || !parsedGuests) return null
    if (!explicitTableValid) return '選んだ卓はこの時間・人数では使えません。別の卓か「自動で入れる」を選んでください。'
    return null
  })
  fields.define('name', 'お名前', () => (name.trim() ? null : 'お名前を入れてください。'), { required: true })
  fields.define('phone', '電話番号', () => phoneProblem(phone) || null)

  const describedBy = (key: string) => (fields.invalid(key) ? `rc-${key}-error` : undefined)

  const inputReason = phoneReservationInputReason([
    { label: '日にち', value: date },
    { label: '時間', value: time },
    { label: '人数', value: parsedGuests !== null ? String(parsedGuests) : '' },
    { label: 'お名前', value: name },
  ])

  const chooseFriend = (item: MatchedFriend | null) => {
    setNotifyTarget(null)
    setFriend(item)
    if (item) setName(item.name)
  }

  const effectiveInitialTime = initialRef.current.time || autoTime
  const dirty = route !== initialRef.current.route
    || date !== initialRef.current.date
    || time !== effectiveInitialTime
    || guestsInput !== initialRef.current.guestsInput
    || tableId !== initialRef.current.tableId
    || name !== ''
    || phone !== ''
    || notify

  const save = async () => {
    setError('')
    saveErrors.reset()
    if (!canWrite || busy) return
    if (fields.submit().length > 0) return
    const currentNow = new Date()
    if (toYmd(now) !== toYmd(currentNow) || date < toYmd(currentNow)) {
      setNow(currentNow)
      setError('日付が変わりました。予約日時を確認してください。')
      return
    }
    if (!dayReady || !hours || !date || !time || !parsedGuests || !openTimes(date, hours, currentNow).includes(time) || !chosenTable) return

    const startsAt = new Date(startOf(date, time))
    const payload: ReservationCreateSubmitInput = {
      storeId,
      source: route === 'phone' ? 'phone' : 'manual',
      customerName: name.trim(),
      customerPhone: normalizePhone(phone) || null,
      lineUid: friend?.lineUid || null,
      guestCount: parsedGuests,
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + STAY_MINUTES * 60_000).toISOString(),
      tableId: chosenTable.id,
      note: route === 'walk_in' ? WALK_IN_NOTE : null,
      notifyLine: canOfferLineNotice && notify,
    }

    const session = submitSessionRef.current
    setSubmitting(true)
    try {
      const result = onSubmit
        ? await onSubmit(payload)
        : await restaurantTestApi.createReservation(accountId, payload).then((res) => ({
          lineFailed: payload.notifyLine && !res.data.lineNotice.sent,
        }))
      if (session !== submitSessionRef.current) return
      onSaved?.(result)
    } catch (caught) {
      if (session !== submitSessionRef.current) return
      const fieldFailure = saveErrors.capture(caught)
      if (!fieldFailure) {
        setError(phoneReservationFailure(caught, staffRole) || describeApiFailure(caught, '保存'))
      }
    } finally {
      if (session === submitSessionRef.current) setSubmitting(false)
    }
  }

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void save()
  }

  const timeReason = time && hours && !validTime ? '営業時間内の時間を選んでください。' : undefined
  const tableReason = tableId !== 'auto' && dayReady && time && parsedGuests && !explicitTableValid
    ? '選んだ卓はこの時間・人数では使えません。'
    : !chosenTable
      ? 'この時間に人数が入る空いた卓がありません。'
      : undefined

  const disabledReason = hoursFailure === scopeKey || (hoursReady && hours === null)
    ? '営業時間を確認してください。'
    : closedDay
      ? 'この曜日は休みです。'
      : inputReason || (!dayReady || !hours ? '営業時間と予約を確認しています。' : timeReason || tableReason)

  const confirmDisabled = canWrite && (
    hoursFailure === scopeKey
    || (hoursReady && hours === null)
    || closedDay
    || !dayReady
    || !hours
    || !validTime
    || Boolean(inputReason)
    || !chosenTable
  )

  return (
    <SaveErrorScope errors={saveErrors}>
      <Dialog
        open={open}
        designWidth={560}
        headerIcon={false}
        title="予約を入れる"
        dirty={dirty}
        busy={busy}
        error={error || undefined}
        cancelLabel="キャンセル"
        confirmLabel="予約を入れる"
        onCancel={onClose}
        onConfirm={save}
        confirmDisabled={confirmDisabled}
        confirmDisabledReason={disabledReason}
        confirmLockedReason={effectiveLock}
      >
        <form className={styles.form} onSubmit={onFormSubmit} noValidate>
          <div className={styles.field}>
            <span className={styles.label}>どこからの予約</span>
            <span className={styles.segment}>
              <SaveErrorField names={['source']}>
                <SegmentedControl<ReservationRoute>
                  aria-label="どこからの予約"
                  value={route}
                  onChange={(next) => {
                    setRoute(next)
                    setNotifyTarget(null)
                  }}
                  options={ROUTE_OPTIONS}
                />
              </SaveErrorField>
            </span>
          </div>

          <div className={styles.dateTimeRow}>
            <div className={styles.field}>
              <Field label="日にち" htmlFor="rc-date" requirement={fields.requirement('date')}>
                <span {...fields.bind('date')}>
                  <SaveErrorField names={['date', 'startsAt', 'starts_at']}>
                    <DateField
                      id="rc-date"
                      aria-label="日にち"
                      value={date}
                      min={toYmd(now)}
                      displayFormat="day"
                      clearable={false}
                      invalid={fields.invalid('date')}
                      aria-describedby={describedBy('date')}
                      onChange={(next) => {
                        if (!next) return
                        setDate(next)
                        if (!timeTouched) {
                          setTime('')
                          setAutoTime('')
                        }
                      }}
                    />
                  </SaveErrorField>
                </span>
                <FieldError id="rc-date-error">{fields.error('date')}</FieldError>
              </Field>
            </div>

            <div className={styles.field}>
              <Field label="時間" htmlFor="rc-time" requirement={fields.requirement('time')}>
                <span {...fields.bind('time')}>
                  <SaveErrorField names={['time', 'startsAt', 'starts_at']}>
                    <TimeField
                      id="rc-time"
                      aria-label="時間"
                      size="field"
                      minuteStep={30}
                      value={time}
                      invalid={fields.invalid('time')}
                      aria-describedby={describedBy('time')}
                      onChange={(next) => {
                        setTimeTouched(true)
                        setTime(next)
                      }}
                    />
                  </SaveErrorField>
                </span>
                <FieldError id="rc-time-error">{fields.error('time')}</FieldError>
              </Field>
            </div>

            <div className={styles.field}>
              <Field label="人数" htmlFor="rc-guests" requirement={fields.requirement('guests')}>
                <SaveErrorField names={['guestCount', 'guest_count']}>
                  <NumberField
                    {...fields.bind('guests')}
                    id="rc-guests"
                    aria-label="人数"
                    unit="名"
                    min={1}
                    max={MAX_GUESTS}
                    note=""
                    value={guestsInput}
                    invalid={fields.invalid('guests')}
                    aria-describedby={describedBy('guests')}
                    onChange={(event) => setGuestsInput(event.target.value)}
                  />
                </SaveErrorField>
                <FieldError id="rc-guests-error">{fields.error('guests')}</FieldError>
              </Field>
            </div>
          </div>

          {hoursFailure === scopeKey ? (
            <div className={styles.statusRow}>
              <p className={styles.hint}>営業時間を読み込めませんでした。</p>
              <Button onClick={() => { setHoursFailure(''); setHoursAttempt((n) => n + 1) }}>営業時間を再読み込み</Button>
            </div>
          ) : hoursReady && hours === null ? (
            <p className={styles.hint}>
              {`${storeName || 'この店舗'}の営業時間が未設定です。`}{' '}
              {canConfigure ? (
                <>開ける時間を設定してください。 <Button variant="text" size="inline" href={hoursHref}>開ける時間を設定する</Button></>
              ) : staffRole === 'staff' ? (
                '管理者に営業時間の設定を依頼してください。'
              ) : null}
            </p>
          ) : closedDay ? (
            <p className={styles.hint}>
              {`${storeName || 'この店舗'}はこの曜日が休みです。`}{' '}
              {canConfigure ? <Button variant="text" size="inline" href={hoursHref}>開ける時間を確認する</Button> : staffRole === 'staff' ? '変更が必要なら管理者に依頼してください。' : null}
            </p>
          ) : null}

          {dayFailure === scopeKey ? (
            <div className={styles.statusRow}>
              <p className={styles.hint}>この日の予約を読み込めませんでした。</p>
              <Button onClick={() => { setDayFailure(''); setDayAttempt((n) => n + 1) }}>予約を再読み込み</Button>
            </div>
          ) : null}

          {capacityReason ? <DialogNote>{capacityReason}</DialogNote> : null}

          <div className={styles.field}>
            <Field label="卓" htmlFor="rc-table" optional>
              <span {...fields.bind('table')}>
                <SaveErrorField names={['tableId', 'table_id']}>
                  <Select
                    id="rc-table"
                    aria-label="卓"
                    size="full"
                    value={tableId}
                    invalid={fields.invalid('table')}
                    options={tableOptions}
                    onChange={setTableId}
                  />
                </SaveErrorField>
              </span>
              <FieldError id="rc-table-error">{fields.error('table')}</FieldError>
            </Field>
          </div>

          <div className={styles.contactRow}>
            <div className={styles.field}>
              <Field label="お名前" htmlFor="rc-name" requirement={fields.requirement('name')}>
                <SaveErrorField names={['name', 'customerName', 'customer_name']}>
                  <TextField
                    {...fields.bind('name')}
                    id="rc-name"
                    aria-label="お名前"
                    autoComplete="off"
                    placeholder="例：山田 太郎"
                    value={name}
                    invalid={fields.invalid('name')}
                    aria-describedby={describedBy('name')}
                    onChange={(event) => setName(event.target.value)}
                  />
                </SaveErrorField>
                <FieldError id="rc-name-error">{fields.error('name')}</FieldError>
              </Field>
            </div>

            <div className={styles.field}>
              <Field label="電話番号" htmlFor="rc-phone" optional>
                <SaveErrorField names={['phone', 'customerPhone', 'customer_phone']}>
                  <TextField
                    {...fields.bind('phone')}
                    id="rc-phone"
                    aria-label="電話番号"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="例：090-1234-5678"
                    value={phone}
                    invalid={fields.invalid('phone')}
                    aria-describedby={describedBy('phone')}
                    onChange={(event) => {
                      setPhone(event.target.value)
                      if (friend) chooseFriend(null)
                    }}
                  />
                </SaveErrorField>
                <FieldError id="rc-phone-error">{fields.error('phone')}</FieldError>
              </Field>
            </div>
          </div>

          {friends.length > 0 ? (
            <div className={styles.friendBox} role="group" aria-label="LINE の友だちの候補">
              <p className={styles.friendTitle}>LINE の友だちが見つかりました</p>
              {friends.slice(0, 3).map((item) => {
                const selected = friend?.lineUid === item.lineUid
                return (
                  <FriendMatchRow
                    key={item.lineUid}
                    name={item.name}
                    selected={selected}
                    inset
                    onSelect={() => chooseFriend(selected ? null : item)}
                    description={item.phone ? `LINE の友だち・${item.phone}` : 'LINE の友だち'}
                  />
                )
              })}
            </div>
          ) : null}

          {canOfferLineNotice ? (
            <div className={styles.notifyRow}>
              <SaveErrorField names={['notify', 'notifyLine']}>
                <Toggle checked={notify} onChange={setNotify} label="LINE で確認を送る" />
              </SaveErrorField>
              <span className={styles.notifyText}>
                <span className={styles.notifyTitle}>LINE で確認を送る</span>
                <span className={styles.notifySub}>友だちのときだけ出ます</span>
              </span>
            </div>
          ) : null}
        </form>
      </Dialog>
    </SaveErrorScope>
  )
}
