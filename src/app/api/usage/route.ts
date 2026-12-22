import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseDevice } from '@/lib/activity/device'
import { getCurrentStaff } from '@/lib/auth/staff'
import { createAdminClient } from '@/lib/supabase/admin'

const eventSchema = z.object({
  kind: z.enum(['page_view', 'tap', 'print', 'error', 'slow']),
  name: z.string().trim().min(1).max(120),
  path: z.string().trim().min(1).max(200),
  props: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
})

const payloadSchema = z.object({
  restaurantId: z.string().uuid(),
  actor: z.enum(['staff', 'guest']),
  visitId: z.string().trim().min(1).max(80),
  guestSessionId: z.string().uuid().nullable().optional(),
  events: z.array(eventSchema).min(1).max(30),
})

export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 })
  }

  const parsed = payloadSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 })
  }

  const data = parsed.data
  let restaurantId = data.restaurantId
  let staffId: string | undefined
  let staffRole: string | undefined

  if (data.actor === 'staff') {
    const staff = await getCurrentStaff()
    if (!staff) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    }
    // Servdeck's admin inside this account is not the restaurant using the app.
    if (staff.adminAccess) return NextResponse.json({ ok: true, count: 0 })
    restaurantId = staff.restaurantId
    staffId = staff.staffId
    staffRole = staff.role
  }

  const device = parseDevice(request.headers.get('user-agent'))
  const admin = createAdminClient()
  const { data: count, error } = await admin.rpc('ingest_usage_events', {
    p_restaurant_id: restaurantId,
    p_actor: data.actor,
    p_visit_id: data.visitId,
    p_events: data.events,
    p_staff_id: staffId,
    p_staff_role: staffRole,
    p_guest_session_id: data.actor === 'guest' ? (data.guestSessionId ?? undefined) : undefined,
    p_device: device,
  })
  if (error) {
    console.error('ingest_usage_events failed', error.code, error.message)
    return NextResponse.json({ error: 'ingest failed' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, count: count ?? 0 })
}
