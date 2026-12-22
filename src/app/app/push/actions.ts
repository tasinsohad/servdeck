'use server'

import { revalidatePath } from 'next/cache'
import { STAFF_TEAM_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail } from '@/lib/actions'
import type { FormState } from '@/lib/forms'
import { staffOrderError } from '@/lib/orders/errors'
import { MAX_ENDPOINT_LENGTH, browserSubscriptionSchema } from '@/lib/push/schemas'

const BAD_SUBSCRIPTION = 'This browser sent notification settings Servdeck cannot use.'

/** Stores this browser's push subscription for the signed-in staff member (their own row only). */
export async function savePushSubscription(subscription: unknown): Promise<FormState> {
  const staff = await requireStaff()
  // The admin's own browser must not start ringing for the owner.
  if (staff.adminAccess) return { error: 'Notifications can only be turned on by the restaurant.' }
  const parsed = browserSubscriptionSchema.safeParse(subscription)
  if (!parsed.success) return { error: BAD_SUBSCRIPTION }
  const supabase = await createClient()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.keys.p256dh,
    p_auth: parsed.data.keys.auth,
  })
  if (error) return { error: staffOrderError(error) ?? fail('save push subscription', error) }
  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app/staff')
  revalidatePath('/app')
  return { message: 'Notifications are on for this phone.' }
}

/** Forgets this browser's push subscription (only if it is the signed-in staff member's). */
export async function deletePushSubscription(endpoint: unknown): Promise<FormState> {
  await requireStaff()
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return { error: BAD_SUBSCRIPTION }
  }
  const supabase = await createClient()
  const { error } = await supabase.rpc('delete_push_subscription', { p_endpoint: endpoint })
  if (error) return { error: staffOrderError(error) ?? fail('delete push subscription', error) }
  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app/staff')
  revalidatePath('/app')
  return { message: 'Notifications are off for this phone.' }
}
