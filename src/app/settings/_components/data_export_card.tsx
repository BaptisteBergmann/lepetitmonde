'use client'

import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { CheckCircle2, Clock, Download, Info, Loader2 } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { requestExport } from '@utils/actions/export'
import { getLocaleTag } from '@utils/formatting'
import { cn } from '@utils/utils'

type ExportBaby = { id: string; name: string; isAdmin: boolean }

type ScopeState =
  | { kind: 'idle' }
  | { kind: 'ready'; url: string; expiresAt: string; started: boolean }
  | { kind: 'rateLimited'; nextAt: string }
  | { kind: 'expired' }
  | { kind: 'error' }

const ACCOUNT = 'account'
const SLOW_AFTER_MS = 10_000

export default function DataExportCard({ babies }: { babies: ExportBaby[] }) {
  const t = useTranslations('settingsPage.export')
  const locale = useLocale()
  const groupId = useId()
  const hintId = `${groupId}-hint`
  const noteId = `${groupId}-note`

  const [scope, setScope] = useState<string>(ACCOUNT)
  // Status is per scope: switching the radio shows the other scope's own state.
  const [states, setStates] = useState<Record<string, ScopeState>>({})
  const [isPending, startTransition] = useTransition()
  const [slow, setSlow] = useState(false)
  const [online, setOnline] = useState(true)
  const downloadRef = useRef<HTMLAnchorElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const state: ScopeState = states[scope] ?? { kind: 'idle' }
  const setState = (key: string, next: ScopeState) => setStates((prev) => ({ ...prev, [key]: next }))

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  useEffect(() => {
    if (!isPending) return
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS)
    return () => { clearTimeout(timer); setSlow(false) }
  }, [isPending])

  // Flips "ready" to "expired" when the expiry passes with the page still open.
  const readyExpiry = state.kind === 'ready' ? state.expiresAt : null
  useEffect(() => {
    if (!readyExpiry) return
    const key = scope
    const delay = Math.min(new Date(readyExpiry).getTime() - Date.now(), 2_147_000_000)
    const timer = setTimeout(() => setStates((prev) => ({ ...prev, [key]: { kind: 'expired' } })), Math.max(delay, 0))
    return () => clearTimeout(timer)
  }, [readyExpiry, scope])

  // Back to idle once the next request is allowed.
  const limitedUntil = state.kind === 'rateLimited' ? state.nextAt : null
  useEffect(() => {
    if (!limitedUntil) return
    const key = scope
    const delay = Math.min(new Date(limitedUntil).getTime() - Date.now(), 2_147_000_000)
    const timer = setTimeout(() => setStates((prev) => ({ ...prev, [key]: { kind: 'idle' } })), Math.max(delay, 0))
    return () => clearTimeout(timer)
  }, [limitedUntil, scope])

  // Focus follows a request's result only (not a radio change): the download link when
  // ready, the panel otherwise.
  const focusAfterRequest = useRef(false)
  useEffect(() => {
    if (!focusAfterRequest.current) return
    focusAfterRequest.current = false
    if (state.kind === 'ready') downloadRef.current?.focus()
    else if (state.kind === 'rateLimited' || state.kind === 'error') panelRef.current?.focus()
  }, [states, scope]) // eslint-disable-line react-hooks/exhaustive-deps -- reads `state`, derived from these two

  const baby = babies.find((b) => b.id === scope)
  const hintKey = scope === ACCOUNT ? 'scopeHintAccount' : baby?.isAdmin ? 'scopeHintAdmin' : 'scopeHintMember'

  function formatWhen(iso: string) {
    const date = new Date(iso)
    const tag = getLocaleTag(locale)
    const time = new Intl.DateTimeFormat(tag, { hour: 'numeric', minute: '2-digit' }).format(date)
    if (date.toDateString() === new Date().toDateString()) return time
    return `${new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short' }).format(date)}, ${time}`
  }

  function handlePrepare() {
    const key = scope
    startTransition(async () => {
      try {
        const result = await requestExport(key === ACCOUNT ? {} : { babyId: key })
        focusAfterRequest.current = true
        if (result.status === 'ready') setState(key, { kind: 'ready', url: result.url, expiresAt: result.expiresAt, started: false })
        else setState(key, { kind: 'rateLimited', nextAt: result.nextAt })
      } catch {
        focusAfterRequest.current = true
        setState(key, { kind: 'error' })
      }
    })
  }

  const prepareDisabled = isPending || !online || state.kind === 'rateLimited'

  return (
    <Card className="border-landing-border bg-landing-surface">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-base font-semibold flex items-center gap-2">
          <Download className="h-4.5 w-4.5 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription className="text-xs text-landing-muted">{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <fieldset className="space-y-2" disabled={isPending}>
          <legend className="mb-2 text-sm font-medium">{t('scopeLegend')}</legend>
          <RadioGroup value={scope} onValueChange={(value) => setScope(String(value))} aria-describedby={hintId} disabled={isPending}>
            <ScopeOption id={ACCOUNT} selected={scope === ACCOUNT} title={t('exportAccount')} hint={t('exportAccountHint')} />
            {babies.map((b) => (
              <ScopeOption key={b.id} id={b.id} selected={scope === b.id} title={t('exportBaby', { babyName: b.name })} hint={t('exportBabyHint')} />
            ))}
          </RadioGroup>
        </fieldset>

        <p id={hintId} className="flex items-start gap-2 text-xs text-landing-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {t(hintKey)}
        </p>

        <div aria-live="polite" className="space-y-3">
          {state.kind === 'ready' && (
            <div ref={panelRef} tabIndex={-1} className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 outline-none">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                {t('ready', { time: formatWhen(state.expiresAt) })}
              </p>
              <a
                ref={downloadRef}
                href={state.url}
                download
                aria-describedby={noteId}
                onClick={() => setState(scope, { ...state, started: true })}
                className={cn(buttonVariants(), 'h-11 w-full cursor-pointer sm:w-auto')}
              >
                <Download aria-hidden />
                {t('download')}
              </a>
              <p id={noteId} className="text-xs text-landing-muted">
                {state.started ? t('downloadStarted') : t('downloadNote')}
              </p>
            </div>
          )}

          {state.kind === 'rateLimited' && (
            <div ref={panelRef} tabIndex={-1} className="flex items-start gap-2 rounded-2xl border border-landing-border bg-muted/40 p-4 text-sm outline-none">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {t('rateLimited', { time: formatWhen(state.nextAt) })}
            </div>
          )}

          {state.kind === 'expired' && (
            <div className="flex items-start gap-2 rounded-2xl border border-landing-border bg-muted/40 p-4 text-sm">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {t('expired')}
            </div>
          )}

          {state.kind === 'error' && (
            <p ref={panelRef as React.RefObject<HTMLParagraphElement>} tabIndex={-1} role="alert" className="text-sm text-destructive outline-none">
              {t('error')}
            </p>
          )}

          {isPending && slow && <p className="text-xs text-landing-muted">{t('slow')}</p>}
        </div>

        {state.kind !== 'ready' && (
          <Button type="button" onClick={handlePrepare} disabled={prepareDisabled} className="h-11 w-full cursor-pointer sm:w-auto">
            {isPending && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />}
            {isPending ? t('preparing') : t('prepare')}
          </Button>
        )}

        <p className="text-xs text-landing-muted">{online ? t('limitNote') : t('offline')}</p>
      </CardContent>
    </Card>
  )
}

function ScopeOption({ id, selected, title, hint }: { id: string; selected: boolean; title: string; hint: string }) {
  return (
    <label
      className={cn(
        'flex min-h-14 cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors motion-reduce:transition-none',
        selected ? 'border-primary bg-primary/5' : 'border-landing-border',
      )}
    >
      <RadioGroupItem value={id} className="mt-0.5" />
      <span className="space-y-0.5">
        <span className="block text-sm font-semibold text-landing-foreground">{title}</span>
        <span className="block text-xs text-landing-muted">{hint}</span>
      </span>
    </label>
  )
}
