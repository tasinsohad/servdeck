'use client'

import { STAFF_HELP_LABEL, type StaffCall } from '@/lib/help/schemas'
import { callChimeKeys } from '@/lib/help/status'
import { notifyDesktop } from '@/lib/push/desktop-alerts'
import { useArrivalChime } from '../use-chime'

/**
 * Triggers audio chimes (when sound is enabled) and desktop notifications (when granted)
 * for incoming calls while a manager is watching the Home overview.
 */
export function OverviewAlerts({ calls }: { calls: StaffCall[] }) {
  useArrivalChime(callChimeKeys(calls), (freshKeys) => {
    for (const key of freshKeys) {
      const [callId] = key.split(':')
      const call = calls.find((item) => item.id === callId)
      if (!call) continue
      const escalated = call.escalationCount > 0
      void notifyDesktop(
        {
          title: escalated ? `Still waiting: Table ${call.tableLabel}` : `Table ${call.tableLabel}: ${STAFF_HELP_LABEL[call.type]}`,
          body: 'Open Live tables to respond.',
          tag: `help-${call.id}`,
          url: '/app/live',
        },
        { dedupe: false },
      )
    }
  })
  return null
}
