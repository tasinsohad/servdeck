'use client'

import { VolumeIcon } from '@/components/icons'
import type { Chime } from './use-chime'

export function ChimeButton({ chime, dark = false }: { chime: Chime; dark?: boolean }) {
  if (chime.unavailable) {
    return (
      <p className={`text-sm ${dark ? 'text-slate-400' : 'text-neutral-600'}`}>
        Sound isn&apos;t available in this browser.
      </p>
    )
  }
  const cls = dark
    ? `inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors ${
        chime.enabled
          ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-950'
          : 'border-slate-600 bg-transparent text-slate-200 hover:bg-slate-800'
      }`
    : 'btn-secondary'
  return (
    <button type="button" aria-pressed={chime.enabled} onClick={chime.toggle} className={cls}>
      <VolumeIcon />
      {chime.enabled ? 'Sound on' : 'Enable sound'}
    </button>
  )
}
