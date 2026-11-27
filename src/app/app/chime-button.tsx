'use client'

import type { Chime } from './use-chime'

export function ChimeButton({ chime }: { chime: Chime }) {
  if (chime.unavailable) {
    return <p className="text-sm text-neutral-600">Sound isn&apos;t available in this browser.</p>
  }
  return (
    <button type="button" aria-pressed={chime.enabled} onClick={chime.toggle} className="btn-secondary">
      {chime.enabled ? 'Sound on' : 'Enable sound'}
    </button>
  )
}
