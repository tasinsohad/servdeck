// Copies the settings the site needs from .env.local to one AWS Amplify environment. Run it yourself:
//   node scripts/amplify-env.mjs            (preview)
//   node scripts/amplify-env.mjs --check    (only says which names are ready, sends nothing)
// Only the names below are sent: never SUPABASE_DB_URL, SERVDECK_FAKE_AI or anything else in the file.
// Values are never printed. Production values come from Vercel by hand: docs/hosting-amplify.md, step 2.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const PLAIN = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'STAFF_LOGIN_EMAIL_DOMAIN',
  'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
  'VAPID_SUBJECT',
]
const SECRET = ['SUPABASE_SECRET_KEY', 'VAPID_PRIVATE_KEY']
const TARGET = ['--app', 'servdeck', '--env', 'preview']

const check = process.argv.includes('--check')
const env = parseEnv(readFileSync(new URL('../.env.local', import.meta.url), 'utf8'))
const missing = [...PLAIN, ...SECRET].filter((name) => !env[name])
if (missing.length) {
  console.error(`Missing in .env.local: ${missing.join(', ')}. Nothing was sent.`)
  process.exit(1)
}

function set(name, value, secret) {
  if (check) return console.log(`ready  ${name}${secret ? ' (secret)' : ''}`)
  const args = ['amplifygen3', 'var', 'set', name, ...(secret ? ['--secret'] : [value]), ...TARGET]
  // A secret goes through standard input, so it isn't visible in the list of running programs.
  const run = spawnSync('aws', args, { input: secret ? value : '', encoding: 'utf8' })
  if (run.status !== 0) {
    const reason = (run.stderr || run.error?.message || '').replaceAll(value, '…').trim()
    console.error(`Could not set ${name}: ${reason}`)
    process.exit(1)
  }
  console.log(`set    ${name}${secret ? ' (secret)' : ''}`)
}

for (const name of PLAIN) set(name, env[name], false)
for (const name of SECRET) set(name, env[name], true)
set('ADMIN_REQUIRE_2FA', 'true', false)
console.log(check ? 'Nothing was sent.' : 'Done. The values are used from the next deployment.')
