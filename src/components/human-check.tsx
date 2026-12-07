"use client"

import { useCallback, useEffect, useRef } from "react"
import Script from "next/script"

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: Record<string, unknown>,
  ) => string
  reset: (widgetId?: string) => void
  remove: (widgetId?: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

interface HumanCheckProps {
  /** Runtime TURNSTILE_SITE_KEY read by a server component; empty = honeypot only. */
  siteKey?: string | null
  /** Must match the `action` passed to verifyHumanCheck. */
  action: string
  locale: string
  /** Changes after a failed submit so the single-use token gets replaced. */
  resetKey?: string
}

// The honeypot is always rendered; the Turnstile script and widget only when a
// site key is set. Hidden with CSS (not type=hidden) so naive bots still fill it.
export function HumanCheck({ siteKey, action, locale, resetKey }: HumanCheckProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<string | null>(null)

  const renderWidget = useCallback(() => {
    if (!siteKey || !containerRef.current || !window.turnstile || widgetIdRef.current) return
    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: siteKey,
      action,
      theme: "auto",
      language: locale,
    })
  }, [siteKey, action, locale])

  useEffect(() => {
    renderWidget()
    return () => {
      if (widgetIdRef.current && window.turnstile) window.turnstile.remove(widgetIdRef.current)
      widgetIdRef.current = null
    }
  }, [renderWidget])

  // Tokens are single-use and the form stays on the page after a failed
  // submit, so ask for a fresh one.
  useEffect(() => {
    if (resetKey && widgetIdRef.current) window.turnstile?.reset(widgetIdRef.current)
  }, [resetKey])

  // Also reset on submit (deferred so the form data is read first): a redirect
  // back to the same URL may not re-render this component.
  useEffect(() => {
    const form = containerRef.current?.closest("form")
    if (!siteKey || !form) return
    const onSubmit = () => {
      setTimeout(() => {
        if (widgetIdRef.current) window.turnstile?.reset(widgetIdRef.current)
      }, 0)
    }
    form.addEventListener("submit", onSubmit)
    return () => form.removeEventListener("submit", onSubmit)
  }, [siteKey])

  return (
    <>
      <div
        aria-hidden="true"
        className="absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
      >
        <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      {siteKey && (
        <>
          <div ref={containerRef} className="flex min-h-[65px] justify-center" />
          <Script src={SCRIPT_SRC} strategy="afterInteractive" onReady={renderWidget} />
        </>
      )}
    </>
  )
}
