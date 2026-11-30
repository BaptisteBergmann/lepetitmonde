'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Globe, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Modal } from '@/components/modal'
import { useConfirm } from '@/components/confirm_provider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createCareEvent, deleteCareEvent, updateCareEvent } from '@utils/actions/care_events'
import type { CareEvent } from '@utils/actions/care_events'
import {
  BREAST_SIDES,
  CARE_KINDS,
  POOP_COLORS,
  POOP_TEXTURES,
  REFLUX_SEVERITIES,
  CARE_KIND_CONFIG,
  CARE_LIMITS,
  type BreastSide,
  type CareKind,
  type PoopColor,
  type PoopTexture,
  type RefluxSeverity,
} from '@utils/care-events'
import { formatDuration } from '@utils/care-duration'
import { deviceTimeZone, displayZone, parseZonedDateTime, toZonedInput } from '@utils/care-time'
import { zoneHint } from '@utils/formatting'
import { cn } from '@utils/utils'
import { ChoiceGroup } from '@/components/choice_group'
import { ToggleChoice, ToggleChoiceGroup } from '@/components/toggle_choice'

// Dot beside the colour name. Approximates the colour with theme tokens; the word carries the meaning.
const COLOR_SWATCH: Record<PoopColor, string> = {
  black: 'bg-foreground',
  green: 'bg-sage',
  yellow: 'bg-chart-1/60',
  brown: 'bg-chart-5',
  red: 'bg-destructive',
  white: 'bg-background ring-foreground/40',
}

const labelClass = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground'

// <input type="datetime-local"> is read and written in `zone`: the entry's own zone when
// editing (so "22:00" on a Paris entry stays 22:00 Paris from anywhere), the device zone
// when adding. Reading it in the device zone would move the entry on save.
function fromLocalInput(value: string, zone: string): Date | null {
  if (!value) return null
  try {
    return parseZonedDateTime(value, zone)
  } catch {
    return null
  }
}

export function CareEventModal({
  babyId,
  event,
  onClose,
  focusDetails,
}: {
  babyId: string
  event?: CareEvent
  onClose: () => void
  // Opened from the "Add colour and texture" strip: scroll the poop details into view.
  focusDetails?: boolean
}) {
  const t = useTranslations('tracker')
  const [saving, setSaving] = useState(false)

  return (
    <Modal
      onClose={onClose}
      dismissible={!saving}
      title={
        <>
          {event ? <Pencil className="h-4.5 w-4.5 text-primary" aria-hidden="true" /> : <Plus className="h-4.5 w-4.5 text-primary" aria-hidden="true" />}
          {event ? t('form.editTitle') : t('form.addTitle')}
        </>
      }
    >
      <CareEventForm babyId={babyId} event={event} onClose={onClose} saving={saving} setSaving={setSaving} focusDetails={focusDetails} />
    </Modal>
  )
}

function CareEventForm({
  babyId,
  event,
  onClose,
  saving,
  setSaving,
  focusDetails,
}: {
  babyId: string
  event?: CareEvent
  onClose: () => void
  focusDetails?: boolean
  saving: boolean
  setSaving: (value: boolean) => void
}) {
  const router = useRouter()
  const t = useTranslations('tracker')
  const confirmAction = useConfirm()
  const isEdit = !!event
  // Frozen at open: if the other parent stops the timer mid-edit, keep sending
  // `endedAt: undefined` so the server keeps the stored end instead of clearing it.
  const [ongoing] = useState(() => !!event?.ongoing)

  // Frozen at open: mirrors the server's "no later than now + 5 min" rule.
  const [openedAt] = useState(() => Date.now())
  // Frozen at open like openedAt: the zone never changes while the modal is up.
  const [zone] = useState(() => (event ? displayZone(event.time_zone, deviceTimeZone()) : deviceTimeZone()))
  const locale = useLocale()
  // Only when editing an entry logged at another UTC offset than this device's.
  const hint = event ? zoneHint(zone, deviceTimeZone(), new Date(event.started_at), locale) : null
  const describedBy = (errorId?: string) => [errorId, hint ? 'care-zone-note' : undefined].filter(Boolean).join(' ') || undefined
  const maxInput = toZonedInput(new Date(openedAt + CARE_LIMITS.futureToleranceMs), zone)

  const [kind, setKind] = useState<CareKind>(event?.kind ?? 'breastfeed')
  const [start, setStart] = useState(() => toZonedInput(event ? new Date(event.started_at) : new Date(openedAt), zone))
  const [end, setEnd] = useState(() => (event?.ended_at ? toZonedInput(new Date(event.ended_at), zone) : ''))
  const [side, setSide] = useState<BreastSide | null>(event?.breast_side ?? null)
  const [amount, setAmount] = useState(event?.amount_ml ? String(event.amount_ml) : '')
  const [pee, setPee] = useState(event?.pee ?? false)
  const [poop, setPoop] = useState(event?.poop ?? false)
  const [poopColor, setPoopColor] = useState<PoopColor | null>(event?.poop_color ?? null)
  const [poopTexture, setPoopTexture] = useState<PoopTexture | null>(event?.poop_texture ?? null)
  const [refluxSeverity, setRefluxSeverity] = useState<RefluxSeverity | null>(event?.reflux_severity ?? null)
  const [note, setNote] = useState(event?.note ?? '')
  const detailsRef = useRef<HTMLDivElement | null>(null)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const touch = (field: string) => setTouched((prev) => ({ ...prev, [field]: true }))

  useEffect(() => {
    if (!focusDetails) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    detailsRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
  }, [focusDetails])

  const config = CARE_KIND_CONFIG[kind]
  const showEnd = config.timed && !ongoing
  const startDate = fromLocalInput(start, zone)
  const endDate = showEnd ? fromLocalInput(end, zone) : null
  const limit = openedAt + CARE_LIMITS.futureToleranceMs
  const amountNumber = amount === '' ? null : /^\d{1,4}$/.test(amount) ? Number(amount) : NaN

  const errors: Partial<Record<'start' | 'end' | 'side' | 'amount' | 'diaper', string>> = {}
  if (!startDate) errors.start = t('form.errors.invalidTime')
  else if (startDate.getTime() > limit) errors.start = t('form.errors.future')
  if (showEnd && end && !endDate) errors.end = t('form.errors.invalidTime')
  else if (startDate && endDate) {
    if (endDate.getTime() < startDate.getTime()) errors.end = t('form.errors.endBeforeStart')
    else if (endDate.getTime() - startDate.getTime() > CARE_LIMITS.maxDurationMs) errors.end = t('form.errors.tooLong')
    else if (endDate.getTime() > limit) errors.end = t('form.errors.future')
  }
  if (config.fields.includes('side') && !side) errors.side = t('form.errors.sideRequired')
  if (config.fields.includes('amount') && amountNumber !== null && (Number.isNaN(amountNumber) || amountNumber < CARE_LIMITS.amountMin || amountNumber > CARE_LIMITS.amountMax)) {
    errors.amount = t('form.errors.amount')
  }
  if (config.fields.includes('diaper') && !pee && !poop) errors.diaper = t('form.errors.diaperRequired')
  const valid = Object.keys(errors).length === 0

  const durationText = startDate && endDate && !errors.end
    ? formatDuration(endDate.getTime() - startDate.getTime(), (key, values) => t(`duration.${key}`, values))
    : null

  const changeKind = (next: CareKind) => {
    // Start, end and note carry over; kind-specific fields don't.
    setKind(next)
    setSide(null)
    setAmount('')
    setPee(false)
    setPoop(false)
    setPoopColor(null)
    setPoopTexture(null)
    setRefluxSeverity(null)
    setTouched({})
  }

  const changePoop = (next: boolean) => {
    setPoop(next)
    touch('diaper')
    // Colour and texture only describe poop; clear them rather than send a combination the server rejects.
    if (!next) {
      setPoopColor(null)
      setPoopTexture(null)
    }
  }

  async function save() {
    if (!valid || saving || !startDate) return
    setSaving(true)
    try {
      const input = {
        kind,
        startedAt: startDate.toISOString(),
        // undefined = "leave the stored end alone" (running entries have none to edit).
        endedAt: ongoing ? undefined : endDate ? endDate.toISOString() : null,
        side: config.fields.includes('side') || config.fields.includes('optionalSide') ? side : null,
        amountMl: config.fields.includes('amount') ? amountNumber : null,
        pee: config.fields.includes('diaper') ? pee : null,
        poop: config.fields.includes('diaper') ? poop : null,
        poopColor: config.fields.includes('diaper') && poop ? poopColor : null,
        poopTexture: config.fields.includes('diaper') && poop ? poopTexture : null,
        refluxSeverity: config.fields.includes('refluxSeverity') ? refluxSeverity : null,
        note: note.trim() || null,
      }
      const result = event ? await updateCareEvent(babyId, event.id, input) : await createCareEvent(babyId, { ...input, timeZone: zone })
      if (!result.ok) {
        toast.error(t(`errors.codes.${result.error}`))
        // A conflict or missing entry means the screen is stale.
        if (result.error === 'conflict' || result.error === 'notFound') {
          onClose()
          router.refresh()
        }
        return
      }
      onClose()
      router.refresh()
    } catch (err) {
      // Thrown messages are masked in production, so only a translated fallback is shown.
      toast.error(err instanceof TypeError ? t('errors.network') : t('errors.save'))
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!event || saving) return
    if (!(await confirmAction({ title: t('form.deleteConfirm'), confirmLabel: t('form.delete'), destructive: true }))) return
    setSaving(true)
    try {
      const result = await deleteCareEvent(babyId, event.id)
      if (!result.ok) toast.error(t(`errors.codes.${result.error}`))
      onClose()
      router.refresh()
    } catch (err) {
      toast.error(err instanceof TypeError ? t('errors.network') : t('errors.delete'))
    } finally {
      setSaving(false)
    }
  }

  const errorText = (field: keyof typeof errors) =>
    touched[field] && errors[field] ? (
      <p id={`${field}-error`} role="alert" className="text-sm text-destructive">{errors[field]}</p>
    ) : null

  return (
    <>
      <form
        id="care-event-form"
        className="flex-1 space-y-4 overflow-y-auto p-5"
        onSubmit={(e) => { e.preventDefault(); void save() }}
      >
        {isEdit ? (
          <>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <config.icon className="size-4" aria-hidden="true" />
              {t(`kinds.${kind}`)}
            </p>
            {hint && (
              <p id="care-zone-note" className="flex items-start gap-2 text-xs text-muted-foreground">
                <Globe className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {t('form.zoneNote', { zone: hint.label })}
              </p>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className={labelClass}>{t('form.kind')}</span>
            <ChoiceGroup
              value={kind}
              onValueChange={changeKind}
              label={t('form.kind')}
              layout="grid-2"
              options={CARE_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`), icon: CARE_KIND_CONFIG[k].icon }))}
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="care-start" className={labelClass}>{config.timed ? t('form.start') : t('form.time')}</Label>
          <Input
            id="care-start"
            type="datetime-local"
            step={60}
            max={maxInput}
            value={start}
            onChange={(e) => { setStart(e.target.value); touch('start') }}
            onBlur={() => touch('start')}
            aria-invalid={touched.start && errors.start ? true : undefined}
            aria-describedby={describedBy(touched.start && errors.start ? 'start-error' : undefined)}
            className="h-11"
          />
          {errorText('start')}
        </div>

        {showEnd && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="care-end" className={labelClass}>{t('form.end')}</Label>
            <div className="flex items-center gap-2">
              <Input
                id="care-end"
                type="datetime-local"
                step={60}
                max={maxInput}
                value={end}
                onChange={(e) => { setEnd(e.target.value); touch('end') }}
                onBlur={() => touch('end')}
                aria-invalid={touched.end && errors.end ? true : undefined}
                aria-describedby={describedBy(touched.end && errors.end ? 'end-error' : undefined)}
                className="h-11"
              />
              <Button type="button" variant="outline" size="lg" onClick={() => { setEnd(toZonedInput(new Date(), zone)); touch('end') }}>
                {t('form.endNow')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t('form.endHint')}</p>
            {durationText && <p className="text-sm text-muted-foreground">{t('form.duration', { duration: durationText })}</p>}
            {errorText('end')}
          </div>
        )}

        {ongoing && <p className="text-sm text-muted-foreground">{t('form.runningNote')}</p>}

        {config.fields.includes('side') && (
          <div className="flex flex-col gap-1.5">
            <span className={labelClass}>{t('form.side')}</span>
            <ChoiceGroup
              value={side}
              onValueChange={(next) => { setSide(next); touch('side') }}
              label={t('form.side')}
              options={BREAST_SIDES.map((s) => ({ value: s, label: t(`sides.${s}`) }))}
            />
            {errorText('side')}
          </div>
        )}

        {config.fields.includes('optionalSide') && (
          <div className="flex flex-col gap-1.5">
            <span className={labelClass}>{t('form.pumpSide')}</span>
            <ChoiceGroup
              value={side}
              onValueChange={setSide}
              label={t('form.pumpSide')}
              options={BREAST_SIDES.map((s) => ({ value: s, label: t(`sides.${s}`) }))}
            />
            {side && (
              <Button type="button" variant="ghost" className="h-11 self-start" onClick={() => setSide(null)}>
                {t('form.clearSide')}
              </Button>
            )}
          </div>
        )}

        {config.fields.includes('amount') && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="care-amount" className={labelClass}>{t('form.amount')}</Label>
            <div className="flex items-center gap-2">
              <Input
                id="care-amount"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                value={amount}
                placeholder={t('form.amountPlaceholder')}
                onChange={(e) => { setAmount(e.target.value.replace(/\D/g, '')); touch('amount') }}
                onBlur={() => touch('amount')}
                aria-invalid={touched.amount && errors.amount ? true : undefined}
                aria-describedby={touched.amount && errors.amount ? 'amount-error' : undefined}
                className="h-11 w-32"
              />
              <span className="text-sm text-muted-foreground" aria-hidden="true">ml</span>
            </div>
            {errorText('amount')}
          </div>
        )}

        {config.fields.includes('refluxSeverity') && (
          <div className="flex flex-col gap-1.5">
            <span className={labelClass}>{t('form.refluxSeverity')}</span>
            <ChoiceGroup
              value={refluxSeverity}
              onValueChange={setRefluxSeverity}
              label={t('form.refluxSeverity')}
              options={REFLUX_SEVERITIES.map((v) => ({ value: v, label: t(`reflux.severities.${v}`) }))}
            />
            {refluxSeverity && (
              <Button type="button" variant="ghost" className="h-11 self-start" onClick={() => setRefluxSeverity(null)}>
                {t('reflux.clearSeverity')}
              </Button>
            )}
          </div>
        )}

        {config.fields.includes('diaper') && (
          <>
            <div className="flex flex-col gap-1.5">
              <span className={labelClass}>{t('form.diaperContents')}</span>
              <ToggleChoiceGroup label={t('form.diaperContents')}>
                <ToggleChoice pressed={pee} onPressedChange={(next) => { setPee(next); touch('diaper') }}>{t('diaper.pee')}</ToggleChoice>
                <ToggleChoice pressed={poop} onPressedChange={changePoop}>{t('diaper.poop')}</ToggleChoice>
              </ToggleChoiceGroup>
              {errors.diaper && (
                touched.diaper
                  ? <p role="alert" className="text-sm text-destructive">{errors.diaper}</p>
                  : <p className="text-sm text-muted-foreground">{errors.diaper}</p>
              )}
            </div>

            {poop && (
              <div ref={detailsRef} className="space-y-4">
                <div className="flex flex-col gap-1.5">
                  <span className={labelClass}>{t('form.poopColor')}</span>
                  <ChoiceGroup
                    value={poopColor}
                    onValueChange={setPoopColor}
                    label={t('form.poopColor')}
                    layout="grid"
                    options={POOP_COLORS.map((c) => ({
                      value: c,
                      label: t(`diaper.colors.${c}`),
                      swatch: <span className={cn('size-4 shrink-0 rounded-full ring-1 ring-border', COLOR_SWATCH[c])} aria-hidden="true" />,
                    }))}
                  />
                  {poopColor && (
                    <Button type="button" variant="ghost" className="h-11 self-start" onClick={() => setPoopColor(null)}>
                      {t('diaper.clearColor')}
                    </Button>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className={labelClass}>{t('form.poopTexture')}</span>
                  <ChoiceGroup
                    value={poopTexture}
                    onValueChange={setPoopTexture}
                    label={t('form.poopTexture')}
                    layout="grid"
                    options={POOP_TEXTURES.map((x) => ({ value: x, label: t(`diaper.textures.${x}`) }))}
                  />
                  {poopTexture && (
                    <Button type="button" variant="ghost" className="h-11 self-start" onClick={() => setPoopTexture(null)}>
                      {t('diaper.clearTexture')}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="care-note" className={labelClass}>{t('form.note')}</Label>
          <textarea
            id="care-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={CARE_LIMITS.noteMax}
            placeholder={t('form.notePlaceholder')}
            className="w-full resize-none rounded-2xl border border-transparent bg-input/50 p-3 text-base transition-[color,box-shadow] duration-200 placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-3 focus:ring-ring/30 md:text-sm"
          />
          {note.length > 400 && (
            <p className="text-xs text-muted-foreground">{note.length}/{CARE_LIMITS.noteMax}</p>
          )}
        </div>
      </form>

      <div className={cn('flex items-center gap-2 border-t border-landing-border bg-landing-background px-5 py-3.5', isEdit ? 'justify-between' : 'justify-end')}>
        {isEdit && (
          <Button type="button" variant="destructive" disabled={saving} onClick={() => void remove()} className="gap-2 cursor-pointer">
            <Trash2 className="size-4" aria-hidden="true" />
            {t('form.delete')}
          </Button>
        )}
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose} className="cursor-pointer">
            {t('form.cancel')}
          </Button>
          <Button type="submit" form="care-event-form" disabled={!valid || saving} className="gap-2 cursor-pointer">
            {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {saving ? t('form.saving') : t('form.save')}
          </Button>
        </div>
      </div>
    </>
  )
}
