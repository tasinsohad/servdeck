'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { AlertIcon, CheckIcon } from '@/components/icons'
import { POLL_MS, isWorking } from '@/lib/menu-import/status'
import { pollMenuImport } from '../actions'

function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" className={`animate-spin motion-reduce:animate-none ${className}`}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

/**
 * "Reading your menu…": checks the import every 3 s while the page is visible (customer-style polling, no Realtime)
 * and refreshes the page once the reader is done. Stops after 10 minutes without an answer.
 */
export function ImportProgress({ importId, photos }: { importId: string; photos: number }) {
  const router = useRouter()
  const [trouble, setTrouble] = useState(false)
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function poll() {
      if (cancelled || inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      clearTimeout(timer)
      try {
        const answer = await pollMenuImport(importId)
        if (cancelled) return
        setTrouble(false)
        if (answer?.stale) {
          setStuck(true)
          return
        }
        if (!answer || !isWorking(answer.status)) {
          router.refresh()
          return
        }
      } catch {
        if (!cancelled) setTrouble(true)
      } finally {
        inFlight = false
      }
      if (!cancelled) timer = setTimeout(() => void poll(), POLL_MS)
    }

    timer = setTimeout(() => void poll(), POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [importId, router])

  return (
    <section aria-label="Import progress" className="card overflow-hidden">
      <div className="flex items-start gap-4 p-4 sm:p-6">
        <span
          aria-hidden
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${
            stuck ? 'bg-amber-50 text-amber-800' : 'bg-brand-tint text-brand-strong'
          }`}
        >
          {stuck ? <AlertIcon className="h-5 w-5" /> : <Spinner />}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p role="status" className="text-base font-semibold text-ink">
            {stuck ? 'Reading your menu took too long.' : 'Reading your menu…'}
          </p>
          {stuck ? (
            <p className="text-sm text-muted">Start again, perhaps with fewer photos. This try does not count.</p>
          ) : (
            <p className="text-sm text-muted">
              This usually takes 20 to 60 seconds. You can leave this page; the import keeps going.
            </p>
          )}
          {trouble && !stuck && (
            <p className="text-sm text-amber-800">Couldn&apos;t check on the import. Trying again…</p>
          )}
        </div>
      </div>
      {stuck ? (
        <div className="border-t border-line px-4 py-3 sm:px-6">
          <Link href="/app/menu/import" className="btn-action min-h-11">
            Start again
          </Link>
        </div>
      ) : (
        <ol className="grid gap-px border-t border-line bg-line text-sm sm:grid-cols-3">
          <li className="flex items-center gap-2 bg-white px-4 py-3 sm:px-6">
            <CheckIcon className="h-4 w-4 text-brand" />
            <span className="text-ink tabular-nums">
              {photos === 1 ? '1 photo uploaded' : `${photos} photos uploaded`}
            </span>
          </li>
          <li className="flex items-center gap-2 bg-white px-4 py-3 sm:px-6">
            <Spinner className="h-4 w-4 text-brand" />
            <span className="font-medium text-ink">Reading dishes and prices</span>
          </li>
          <li className="flex items-center gap-2 bg-white px-4 py-3 text-muted sm:px-6">
            <span aria-hidden className="h-4 w-4 rounded-full border-2 border-line" />
            <span>Ready for you to check</span>
          </li>
        </ol>
      )}
    </section>
  )
}
