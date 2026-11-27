'use client'

import { useState, useSyncExternalStore } from 'react'
import { BellIcon } from '@/components/icons'
import { desktopAlertPermission, notifyDesktop, requestDesktopAlerts } from '@/lib/push/desktop-alerts'

const subscribeNothing = () => () => {}

/**
 * Compact desktop alert toggle (primarily for the kitchen board where Web Push isn't phone-installed).
 * Lets staff enable OS browser notifications with one click and triggers a test notification.
 */
export function DesktopAlertButton({ dark = false }: { dark?: boolean }) {
  const browserPerm = useSyncExternalStore(subscribeNothing, desktopAlertPermission, () => null)
  const [override, setOverride] = useState<NotificationPermission | 'unsupported' | null>(null)
  const [busy, setBusy] = useState(false)
  const permission = override ?? browserPerm

  if (permission === null || permission === 'unsupported') return null

  if (permission === 'granted') {
    return (
      <span
        className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium ${
          dark
            ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300'
            : 'border-emerald-200 bg-brand-tint text-brand-strong'
        }`}
      >
        <BellIcon className="h-4 w-4" />
        Desktop alerts on
      </span>
    )
  }

  if (permission === 'denied') {
    return (
      <span
        title="Allow notifications in your browser site settings, then reload."
        className={`text-xs font-medium ${dark ? 'text-slate-400' : 'text-neutral-500'}`}
      >
        Alerts blocked in browser
      </span>
    )
  }

  async function enable() {
    setBusy(true)
    try {
      const next = await requestDesktopAlerts()
      setOverride(next)
      if (next === 'granted') {
        void notifyDesktop(
          {
            title: 'Servdeck alerts enabled',
            body: 'New orders will alert this screen automatically.',
            tag: 'servdeck-alerts-enabled',
            url: '/app/kitchen',
          },
          { dedupe: false },
        )
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void enable()}
      className={
        dark
          ? 'inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-600 bg-transparent px-3 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50'
          : 'btn-secondary min-h-10'
      }
    >
      <BellIcon className="h-4 w-4" />
      Enable alerts
    </button>
  )
}
