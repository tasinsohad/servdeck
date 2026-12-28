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
 * Checked by the Android app's background service (ServdeckShiftService.java) while a waiter is signed in. `direct` lets
 * it ask the database between two checks here: every 4 seconds through this server would be about 650,000 requests a
 * month per phone, and AWS Amplify's free plan stops the site at 1 million. The token is the caller's own.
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
  const { data: { session } } = await supabase.auth.getSession()
  const openCalls = sortStaffCalls(activeCalls.filter((call) => call.status === 'open'))
  const t = staffText(staff.lang)

  return NextResponse.json(
    {
      monitor: true,
      onShift: staff.onShift,
      direct: session && {
        url: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/get_active_help_calls`,
        key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        token: session.access_token,
        body: { p_restaurant_id: staff.restaurantId },
      },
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
