import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getCurrentStaff } from '@/lib/auth/staff'
import { loadActiveCalls } from '@/lib/help/load'
import { sortStaffCalls } from '@/lib/help/status'
import { staffText } from '@/lib/i18n/staff'
import { createClient } from '@/lib/supabase/server'

const claimBodySchema = z.object({
  action: z.literal('claim'),
  callId: z.string().uuid(),
})

const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * Lightweight authenticated endpoint polled by the native Android background shift service
 * when the phone is locked or Servdeck is in the background.
 */
export async function GET() {
  const staff = await getCurrentStaff()
  if (!staff || staff.restaurantStatus !== 'active' || staff.mustChangePassword) {
    return NextResponse.json({ error: 'unauthorized', calls: [] }, { status: 401, headers: NO_STORE })
  }
  if (staff.role !== 'waiter') {
    return NextResponse.json({ calls: [], monitor: false }, { status: 200, headers: NO_STORE })
  }
  if (!staff.onShift) {
    return NextResponse.json({ calls: [], monitor: true, onShift: false }, { status: 200, headers: NO_STORE })
  }

  const supabase = await createClient()
  const activeCalls = await loadActiveCalls(supabase, staff.restaurantId)
  const openCalls = sortStaffCalls(activeCalls.filter((call) => call.status === 'open'))
  const t = staffText(staff.lang)

  return NextResponse.json(
    {
      monitor: true,
      onShift: staff.onShift,
      calls: openCalls.map((call) => ({
        id: call.id,
        key: `${call.id}:${call.escalationCount}`,
        tableLabel: call.tableLabel,
        type: call.type,
        escalationCount: call.escalationCount,
        title: t.live.incomingCall,
        label: t.live.callLabel(call.tableLabel, t.common.helpTypes[call.type]),
        pickUpLabel: t.live.pickUpCall,
        silenceLabel: t.live.silenceRing,
      })),
    },
    { status: 200, headers: NO_STORE },
  )
}

/**
 * Allows Android lock-screen incoming-call notifications / overlay buttons to pick up (claim)
 * a waiting call directly via the existing cookie-authenticated Supabase session.
 */
export async function POST(request: Request) {
  const staff = await getCurrentStaff()
  if (!staff || staff.restaurantStatus !== 'active' || staff.mustChangePassword) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE })
  }
  if (staff.role !== 'waiter' && staff.role !== 'manager') {
    return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400, headers: NO_STORE })
  }
  const parsed = claimBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400, headers: NO_STORE })
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc('claim_help_call', { p_call_id: parsed.data.callId })
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 409, headers: NO_STORE })
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: NO_STORE })
}
