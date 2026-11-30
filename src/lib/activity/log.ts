import 'server-only'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/lib/supabase/database.types'
import { parseDevice } from './device'

export type ActivityActor = 'staff' | 'guest' | 'admin' | 'system'

export async function requestDevice(): Promise<string> {
  try {
    const h = await headers()
    return parseDevice(h.get('user-agent'))
  } catch {
    return 'Unknown'
  }
}

export type RecordActivityParams = {
  restaurantId?: string | null
  actor: ActivityActor
  staffId?: string | null
  staffName?: string | null
  staffRole?: string | null
  action: string
  targetType: string
  targetId?: string | null
  targetLabel?: string | null
  details?: Json
  device?: string | null
}

/**
 * Records a non-row server action (auth, print, export) into public.activity_log.
 * Failures are swallowed after logging so audit writes never block user actions.
 */
export async function recordActivity(params: RecordActivityParams): Promise<void> {
  try {
    const device = params.device ?? (await requestDevice())
    const admin = createAdminClient()
    const { error } = await admin.rpc('record_activity', {
      p_restaurant_id: (params.restaurantId ?? null) as unknown as string,
      p_actor: params.actor,
      p_staff_id: params.staffId ?? undefined,
      p_staff_name: params.staffName ?? undefined,
      p_staff_role: params.staffRole ?? undefined,
      p_action: params.action,
      p_target_type: params.targetType,
      p_target_id: params.targetId ?? undefined,
      p_target_label: params.targetLabel ?? undefined,
      p_details: params.details ?? {},
      p_device: device,
    })
    if (error) console.error('record_activity rpc failed', error.code, error.message)
  } catch (error) {
    console.error('record_activity failed', error)
  }
}
