// Runs supabase/tests/*.test.sql (pgTAP) directly against SUPABASE_DB_URL.
// Used instead of `supabase test db`, which needs Docker. Never prints secrets.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { isWrappedInRollback } from './pgtap-guard.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
try {
  process.loadEnvFile('.env.local')
} catch {
  console.error('run-pgtap: .env.local not found (copy .env.example)')
  process.exit(1)
}
const url = process.env.SUPABASE_DB_URL
if (!url) {
  console.error('run-pgtap: SUPABASE_DB_URL is empty in .env.local')
  process.exit(1)
}

const dir = join(root, 'supabase', 'tests')
const files = readdirSync(dir).filter((f) => f.endsWith('.test.sql')).sort()
if (files.length === 0) {
  console.error('run-pgtap: no *.test.sql files found')
  process.exit(1)
}

// The dev database is shared: a test file that could commit is refused before we connect.
const unsafe = files.filter((file) => !isWrappedInRollback(readFileSync(join(dir, file), 'utf8')))
if (unsafe.length > 0) {
  for (const file of unsafe) {
    console.error(`run-pgtap: ${file} must start with "begin;" and end with "rollback;" so it never commits`)
  }
  process.exit(1)
}

// Dev pooler certificate chain is not in Node's trust store.
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
let failed = false

try {
  await client.connect()
  for (const file of files) {
    console.log(`# ${file}`)
    const sql = readFileSync(join(dir, file), 'utf8')
    // Fail fast instead of hanging when a test stalls against the live cron jobs' locks.
    await client.query("set lock_timeout = '10s'; set statement_timeout = '60s'")
    let results
    try {
      results = await client.query(sql)
    } catch (err) {
      console.error(`ERROR in ${file}: ${err.message} (code ${err.code ?? 'n/a'})`)
      try { await client.query('rollback') } catch {}
      failed = true
      continue
    }
    const list = Array.isArray(results) ? results : [results]
    const lines = []
    for (const r of list) {
      for (const row of r.rows ?? []) {
        for (const v of Object.values(row)) if (typeof v === 'string') lines.push(v)
      }
    }
    lines.forEach((l) => console.log(l))
    const planLine = lines.find((l) => /^1\.\.\d+$/.test(l))
    const planned = planLine ? Number(planLine.slice(3)) : null
    const oks = lines.filter((l) => /^ok\b/.test(l)).length
    const bad = lines.filter((l) => /^not ok\b/.test(l) || l.startsWith('# Looks like'))
    if (bad.length) failed = true
    if (planned === null || planned !== oks) {
      console.error(`${file}: plan ${planned} does not match ${oks} passing tests`)
      failed = true
    }
  }
} catch (err) {
  console.error(`run-pgtap: ${err.message} (code ${err.code ?? 'n/a'})`)
  failed = true
} finally {
  try { await client.query('rollback') } catch {}
  await client.end().catch(() => {})
}
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS')
process.exit(failed ? 1 : 0)
