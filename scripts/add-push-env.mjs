// Adds Web Push settings to the git-ignored .env.local: a VAPID key pair from the web-push CLI, the VAPID
// subject and a CRON_SECRET for /api/push/escalations. Prints variable names only, never values.
// Usage: node scripts/add-push-env.mjs   (leaves variables that already have a value alone)
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const file = join(root, '.env.local')
if (!existsSync(file)) {
  console.error('add-push-env: .env.local not found (copy .env.example first)')
  process.exit(1)
}

let text = readFileSync(file, 'utf8')
const hasValue = (name) => new RegExp(`^${name}=\\S+`, 'm').test(text)
const values = {}

// The two keys belong together: regenerate both if either is missing.
if (!hasValue('NEXT_PUBLIC_VAPID_PUBLIC_KEY') || !hasValue('VAPID_PRIVATE_KEY')) {
  const output = execFileSync('npx', ['--no-install', 'web-push', 'generate-vapid-keys', '--json'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const keys = JSON.parse(output)
  values.NEXT_PUBLIC_VAPID_PUBLIC_KEY = keys.publicKey
  values.VAPID_PRIVATE_KEY = keys.privateKey
}
if (!hasValue('VAPID_SUBJECT')) values.VAPID_SUBJECT = 'mailto:push@servdeck.app'
if (!hasValue('CRON_SECRET')) values.CRON_SECRET = randomBytes(32).toString('hex')

const names = Object.keys(values)
if (names.length === 0) {
  console.log('add-push-env: push settings already present; nothing changed')
  process.exit(0)
}
// Remove any existing (empty or stale) line for the names being written, then append them.
for (const name of names) text = text.replace(new RegExp(`^${name}=.*(\\r?\\n|$)`, 'm'), '')
if (text.length > 0 && !text.endsWith('\n')) text += '\n'
text += names.map((name) => `${name}=${values[name]}`).join('\n') + '\n'
writeFileSync(file, text)
console.log(`add-push-env: wrote ${names.join(', ')} to .env.local`)
