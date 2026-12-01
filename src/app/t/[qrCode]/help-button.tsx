'use client'

import { useState } from 'react'
import { BellIcon } from '@/components/icons'
import { dictionaries, type Dictionary, type Lang } from '@/lib/i18n'
import type { CallHelpError } from '@/lib/help/errors'
import { HELP_TYPES, type CustomerCall, type HelpType } from '@/lib/help/schemas'
import { activeCalls } from '@/lib/help/status'
import { callHelp } from './help-actions'
import { useModalDialog } from '@/components/use-modal-dialog'

type Props = {
  qrCode: string
  lang: Lang
  /** The tab's calls, including ones this page just sent. */
  calls: CustomerCall[]
  /** A call went through (new or already open): show it and poll. */
  onSent: (call: CustomerCall) => void
}

function typeText(t: Dictionary, type: HelpType): string {
  switch (type) {
    case 'waiter':
      return t.helpWaiter
    case 'bill':
      return t.helpBill
    case 'water':
      return t.helpWater
  }
}

function errorText(t: Dictionary, error: CallHelpError | 'network'): string {
  switch (error) {
    case 'too_soon':
      return t.helpTooSoon
    case 'rate_limited':
      return t.helpRateLimited
    case 'inactive':
      return t.helpInactive
    case 'locked':
      return t.helpLocked
    case 'invalid':
    case 'failed':
    case 'network':
      return t.helpFailed
  }
}

/** The floating Help button, its three choices, and a live region that follows each call. */
export function HelpButton({ qrCode, lang, calls, onSent }: Props) {
  const t = dictionaries[lang]
  const [open, setOpen] = useState(false)
  // iOS Safari does not focus buttons on tap, so remember what opened the dialog explicitly.
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const active = activeCalls(calls)

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-20 mx-auto flex max-w-lg flex-col items-end gap-2 px-4">
        {/* A live region must exist before its text changes to be announced, so it is always rendered. */}
        <div role="status" aria-label={t.helpRequests} className="flex flex-col items-end gap-1">
          {active.map((call) => (
            <p key={call.id} className={`pointer-events-auto rounded-lg border border-line border-l-4 bg-white px-3 py-2 text-[13px] font-medium text-ink shadow-lg ${call.status === 'claimed' ? 'border-l-brand' : 'border-l-red-600'}`}>
              {typeText(t, call.type)}: {call.status === 'claimed' ? t.helpOnTheWay : t.helpNotified}
            </p>
          ))}
        </div>
        <button
          type="button"
          className="pointer-events-auto inline-flex min-h-12 items-center gap-2 rounded-full border border-ink bg-white px-5 text-[14px] font-semibold text-ink shadow-lg"
          onClick={(event) => {
            setOpener(event.currentTarget)
            setOpen(true)
          }}
        >
          <BellIcon className="h-5 w-5" aria-hidden="true" />
          {t.help}
        </button>
      </div>
      {open && (
        <HelpDialog qrCode={qrCode} lang={lang} opener={opener} onClose={() => setOpen(false)} onSent={onSent} />
      )}
    </>
  )
}

type DialogProps = {
  qrCode: string
  lang: Lang
  opener: HTMLElement | null
  onClose: () => void
  onSent: (call: CustomerCall) => void
}

function HelpDialog({ qrCode, lang, opener, onClose, onSent }: DialogProps) {
  const t = dictionaries[lang]
  const modal = useModalDialog(onClose, opener)
  const [sending, setSending] = useState<HelpType | null>(null)
  const [error, setError] = useState<CallHelpError | 'network' | null>(null)

  async function send(type: HelpType) {
    setSending(type)
    setError(null)
    let result: Awaited<ReturnType<typeof callHelp>>
    try {
      result = await callHelp(qrCode, type)
    } catch {
      setSending(null)
      setError('network')
      return
    }
    if (result.ok) {
      onSent(result.call)
      onClose()
      return
    }
    setSending(null)
    setError(result.error)
  }

  return (
    <dialog
      {...modal}
      aria-labelledby="help-title"
      className="fixed inset-0 z-30 m-0 h-full max-h-none w-full max-w-none hidden items-end justify-center bg-black/40 p-0 backdrop:bg-transparent open:flex sm:items-center"
    >
      <div className="w-full max-w-lg rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink shadow-lg sm:rounded-2xl">
        <div aria-hidden="true" className="mx-auto mb-3 h-1 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-start gap-3">
          <h2 id="help-title" className="flex-1 text-[17px] font-bold tracking-tight">{t.helpTitle}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="-mr-2 -mt-1 inline-flex h-11 w-11 items-center justify-center rounded-lg text-2xl leading-none text-neutral-600 hover:bg-mist">
            ×
          </button>
        </div>
        <div className="mt-4 grid gap-2">
          {HELP_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              disabled={sending !== null}
              onClick={() => void send(type)}
              className="btn-secondary min-h-14 justify-center text-[15px] font-semibold"
            >
              {typeText(t, type)}
            </button>
          ))}
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {errorText(t, error)}
          </p>
        )}
      </div>
    </dialog>
  )
}
