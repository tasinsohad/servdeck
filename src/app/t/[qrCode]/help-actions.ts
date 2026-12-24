'use server'

import { runAfterResponse } from '@/lib/after-response'
import { createAdminClient } from '@/lib/supabase/admin'
import { fail, parseQrCode } from '@/lib/actions'
import { callHelpRpcFailure, type CallHelpResult } from '@/lib/help/errors'
import { helpCallResultSchema, helpTypeSchema } from '@/lib/help/schemas'
import { ensureGuestDeviceId } from '@/lib/orders/guest-device'
import { notifyHelpCall } from '@/lib/push/notify'

/**
 * A customer's "Call waiter / Bring the bill / Water" at the table behind qrCode. call_help() is executable by
 * the service role only; it opens the tab if needed, applies the cooldown, and returns the call already open
 * for a repeated tap. Waiters on shift (or the managers) get a push once the response has gone out.
 */
export async function callHelp(qrCode: unknown, type: unknown): Promise<CallHelpResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, error: 'inactive' }
  const helpType = helpTypeSchema.safeParse(type)
  if (!helpType.success) return { ok: false, error: 'invalid' }

  const deviceId = await ensureGuestDeviceId()
  const { data, error } = await createAdminClient().rpc('call_help', {
    p_code: code,
    p_type: helpType.data,
    ...(deviceId ? { p_device_id: deviceId } : {}),
  })
  if (error) {
    const failure = callHelpRpcFailure(error)
    if (failure) return { ok: false, error: failure }
    fail('call help', error)
    return { ok: false, error: 'failed' }
  }
  const result = helpCallResultSchema.safeParse(data)
  if (!result.success) {
    fail('read help call', { message: result.error.message })
    return { ok: false, error: 'failed' }
  }
  const { call, duplicate, restaurantId, tableLabel } = result.data
  if (!duplicate) {
    await runAfterResponse(() => notifyHelpCall({ restaurantId, callId: call.id, tableLabel, type: call.type }))
  }
  return { ok: true, call }
}
