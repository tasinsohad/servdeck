// Adds or removes a Servdeck platform admin. Admin accounts are never created in the app.
//   npm run admin:add -- you@example.com owner        (or support)
//   npm run admin:add -- --remove you@example.com
// Creates the Supabase Auth user if it does not exist (with a random password nobody sees), records the role in
// platform_admins (running it again for an existing admin just updates the role) and prints a one-time link to
// choose a password; the first admin login then sets up the authenticator app. Reads NEXT_PUBLIC_SUPABASE_URL,
// SUPABASE_SECRET_KEY and NEXT_PUBLIC_SITE_URL from the environment or .env.local and never prints them.
// The printed link signs its holder in once: don't share it.
import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { parseAdminArgs } from './admin-args.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
try {
  process.loadEnvFile('.env.local') // never overrides variables already set in the environment
} catch {
  // no .env.local: everything must come from the environment
}

const args = parseAdminArgs(process.argv.slice(2))
if (!args.ok) {
  console.error(args.error)
  process.exit(1)
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const secret = process.env.SUPABASE_SECRET_KEY
const site = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')
if (!url || !secret) {
  console.error('admin:add: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set')
  process.exit(1)
}
const supabase = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } })

/** The Auth user with this email, or null. The admin API cannot look users up by email, so page through them. */
async function findUser(email) {
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const user = data.users.find((u) => u.email?.toLowerCase() === email)
    if (user) return user
    if (data.users.length < 1000) return null
  }
}

async function main() {
  if (args.mode === 'remove') {
    const user = await findUser(args.email)
    if (!user) {
      console.log(`admin:add: ${args.email} has no account; nothing to remove`)
      return
    }
    const { error } = await supabase.from('platform_admins').delete().eq('user_id', user.id)
    if (error) throw error
    console.log(`admin:add: ${args.email} is no longer a platform admin (the login itself still exists)`)
    return
  }

  let user = await findUser(args.email)
  if (!user) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: args.email,
      password: randomBytes(24).toString('base64url'),
      email_confirm: true,
    })
    if (error) throw error
    user = data.user
  }
  const { data: staffRow, error: staffError } = await supabase.from('staff').select('id').eq('user_id', user.id).maybeSingle()
  if (staffError) throw staffError
  if (staffRow) {
    console.error('admin:add: this account belongs to a restaurant; use a separate email for admin work')
    process.exit(1)
  }
  const { error: upsertError } = await supabase
    .from('platform_admins')
    .upsert({ user_id: user.id, role: args.role }, { onConflict: 'user_id' })
  if (upsertError) throw upsertError

  const { data: link, error: linkError } = await supabase.auth.admin.generateLink({
    type: 'recovery',
    email: args.email,
    options: { redirectTo: `${site}/auth/recovery?next=/admin` },
  })
  if (linkError) throw linkError
  console.log(`admin:add: ${args.email} is a platform admin (${args.role}).`)
  console.log('Open this one-time link within the hour to choose a password, then set up your authenticator app.')
  console.log("Don't share it or paste it anywhere: it signs you in.")
  console.log(link.properties.action_link)
}

main().catch((err) => {
  console.error(`admin:add: ${err?.message ?? err}`)
  process.exit(1)
})
