'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { fail, parseId } from '@/lib/actions'
import { openAccount } from '@/lib/admin/access'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { adminRpcFailure } from '@/lib/admin/errors'
import { createRestaurantFormSchema } from '@/lib/admin/forms'
import { newTempPassword } from '@/lib/codes'
import { firstIssue, formFields, formValues, type FormState } from '@/lib/forms'
import { siteUrl } from '@/lib/site'
import { makeRestaurantSlug } from '@/lib/slug'
import { createAdminClient } from '@/lib/supabase/admin'

export type CreateRestaurantState = FormState & {
  created?: { id: string; name: string; email: string; tempPassword: string; loginUrl: string }
}

const EMAIL_TAKEN = 'That email already has a Servdeck account. Use another email.'

/** Creates a client's restaurant and its owner's login. The temporary password is returned once and never stored. */
export async function createRestaurant(_prev: CreateRestaurantState, form: FormData): Promise<CreateRestaurantState> {
  const gate = await adminFor('create_restaurant')
  if (!gate.ok) return { error: gate.error }
  const parsed = createRestaurantFormSchema.safeParse(formFields(form, ['restaurantName', 'ownerName', 'ownerEmail']))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const { restaurantName, ownerName, ownerEmail } = parsed.data

  const db = createAdminClient()
  const tempPassword = newTempPassword()
  const { data: created, error: authError } = await db.auth.admin.createUser({
    email: ownerEmail,
    password: tempPassword,
    email_confirm: true, // no email is sent: the admin hands over the login
    user_metadata: { full_name: ownerName },
  })
  if (authError) {
    const taken = authError.code === 'email_exists' || authError.code === 'user_already_exists'
    return { error: taken ? EMAIL_TAKEN : fail('createUser', authError), values: formValues(form) }
  }

  const { data: id, error } = await db.rpc('admin_create_restaurant', {
    p_admin_id: gate.admin.userId,
    p_owner_user_id: created.user.id,
    p_restaurant_name: restaurantName,
    p_slug: makeRestaurantSlug(restaurantName),
    p_owner_name: ownerName,
    p_ip: await requestIp(),
  })
  if (error) {
    // don't leave a login without a restaurant behind
    const { error: cleanupError } = await db.auth.admin.deleteUser(created.user.id)
    if (cleanupError) console.error('orphan owner login cleanup failed', created.user.id, cleanupError.code)
    return { error: adminRpcFailure('admin_create_restaurant', error), values: formValues(form) }
  }

  revalidatePath('/admin/restaurants')
  revalidatePath('/admin')
  return { created: { id, name: restaurantName, email: ownerEmail, tempPassword, loginUrl: `${siteUrl()}/login` } }
}

/** "Manage account": opens the restaurant's staff app as its owner, in this browser (src/lib/admin/access.ts). */
// useActionState passes (prev, formData) after the bound restaurant; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function openRestaurantAccount(restaurantId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const gate = await adminFor('open_account')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: 'Restaurant not found. It may have been deleted.' }
  const error = await openAccount(gate.admin.userId, id)
  if (error) return { error }
  // Drop any staff page this browser kept from another account.
  revalidatePath('/app', 'layout')
  redirect('/app')
}
