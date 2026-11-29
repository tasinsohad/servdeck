'use client'

import { VolumeIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import type { Chime } from './use-chime'

export function ChimeButton({ chime, dark = false }: { chime: Chime; dark?: boolean }) {
  const t = useT()
  if (chime.unavailable) {
    return (
      <p className={`text-sm ${dark ? 'text-slate-400' : 'text-neutral-600'}`}>
        {t.live.soundUnavailable}
      </p>
    )
  }
  const cls = dark
    ? `inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors ${
        chime.enabled
          ? 'border-emerald-700 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-950'
          : 'border-slate-600 bg-transparent text-slate-200 hover:bg-slate-800'
      }`
    : 'inline-flex min-h-11 w-full items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-medium text-neutral-700 transition-colors hover:bg-mist sm:w-auto sm:min-h-9'
  return (
    <button type="button" aria-pressed={chime.enabled} onClick={chime.toggle} className={cls}>
      <VolumeIcon />
      {chime.enabled ? t.live.soundOn : t.live.enableSound}
      {!dark && (
        <span
          aria-hidden
          className={`relative ml-auto inline-flex h-4 w-7 items-center rounded-full sm:ml-2 ${chime.enabled ? 'bg-brand' : 'bg-neutral-300'}`}
        >
          <span className={`absolute h-3 w-3 rounded-full bg-white shadow transition-transform ${chime.enabled ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
        </span>
      )}
    </button>
  )
}
