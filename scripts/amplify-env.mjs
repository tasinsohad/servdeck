// Copies the settings the site needs from .env.local to one AWS Amplify environment. Run it yourself:
//   node scripts/amplify-env.mjs                 the test site (preview)
//   node scripts/amplify-env.mjs --production    the live site
//   add --check to only see which names are ready; nothing is sent
// Everything the site can use is sent. Left out on purpose: see NOT_FOR_AMPLIFY.
// Values are never printed.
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
// Sent when the file has them.
const OPTIONAL_PLAIN = ['NEXT_PUBLIC_BANGLA']
const OPTIONAL_SECRET = ['CRON_SECRET', 'ANTHROPIC_API_KEY']
const NOT_FOR_AMPLIFY = {
  SUPABASE_DB_URL: 'full database password, only used by scripts on this computer',
  SERVDECK_FAKE_AI: 'test mode, ignored by the real site',
  NEXT_PUBLIC_SITE_URL: "this computer's address; the Amplify address is set separately",
  ADMIN_REQUIRE_2FA: 'always set to true',
  CLIENT_IP_HOPS: 'measured on Amplify itself',
}
const production = process.argv.includes('--production')
const TARGET = ['--app', 'servdeck', '--env', production ? 'production' : 'preview']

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

const plain = [...PLAIN, ...OPTIONAL_PLAIN.filter((name) => env[name])]
const secret = [...SECRET, ...OPTIONAL_SECRET.filter((name) => env[name])]
for (const name of plain) set(name, env[name], false)
for (const name of secret) set(name, env[name], true)
set('ADMIN_REQUIRE_2FA', 'true', false)
for (const name of Object.keys(env)) {
  if (plain.includes(name) || secret.includes(name)) continue
  console.log(`left out ${name}: ${NOT_FOR_AMPLIFY[name] ?? (env[name] ? 'the site does not use it' : 'empty')}`)
}
console.log(check ? 'Nothing was sent.' : `Done: ${production ? 'live site' : 'test site'}. The values are used from the next deployment.`)
