'use client'

import { useT } from '@/components/staff-text'
import type { StaffCall } from '@/lib/help/schemas'
import { callChimeKeys } from '@/lib/help/status'
import { notifyDesktop } from '@/lib/push/desktop-alerts'
import { useArrivalChime } from '../use-chime'

/**
 * Triggers audio chimes (when sound is enabled) and desktop notifications (when granted)
 * for incoming calls while a manager is watching the Home overview.
 */
export function OverviewAlerts({ calls }: { calls: StaffCall[] }) {
  const t = useT()
  useArrivalChime(callChimeKeys(calls), (freshKeys) => {
    for (const key of freshKeys) {
      const [callId] = key.split(':')
      const call = calls.find((item) => item.id === callId)
      if (!call) continue
      const escalated = call.escalationCount > 0
      void notifyDesktop(
        {
          title: escalated
            ? t.live.stillWaitingTitle(call.tableLabel)
            : t.live.callLabel(call.tableLabel, t.common.helpTypes[call.type]),
          body: t.live.openLiveToRespond,
          tag: `help-${call.id}`,
          url: '/app/live',
        },
        { dedupe: false },
      )
    }
  })
  return null
}
