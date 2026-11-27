// Points the help-call escalation job at the app: stores the app's origin and CRON_SECRET in Supabase Vault,
// where public.run_help_call_escalation() reads them, or removes both. Never prints the secret.
//   npm run cron:target -- https://servdeck.example.com   set (the job then POSTs to /api/push/escalations)
//   npm run cron:target -- --clear                        remove (calls still escalate, without pushes)
// SUPABASE_DB_URL and CRON_SECRET come from the environment if set, otherwise from .env.local — so for
// production run it with the production values in the environment.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
try {
  process.loadEnvFile(".env.local"); // never overrides variables already set in the environment
} catch {
  // no .env.local: everything must come from the environment
}

const arg = process.argv[2] ?? "";
const clear = arg === "--clear";
let origin = "";
if (!clear) {
  try {
    const url = new URL(arg);
    if (url.protocol !== "https:") throw new Error("not https");
    origin = url.origin;
  } catch {
    console.error(
      "usage: npm run cron:target -- https://<app host>   |   npm run cron:target -- --clear",
    );
    process.exit(1);
  }
}
const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) {
  console.error("set-cron-target: SUPABASE_DB_URL is not set");
  process.exit(1);
}
const secret = process.env.CRON_SECRET ?? "";
if (!clear && secret.length < 32) {
  console.error(
    "set-cron-target: CRON_SECRET must be set and at least 32 characters",
  );
  process.exit(1);
}

// Dev pooler certificate chain is not in Node's trust store. Production needs Supabase's CA instead of this bypass.
const client = new pg.Client({
  connectionString: dbUrl,
  ssl: { rejectUnauthorized: false },
});

async function upsertSecret(name, value) {
  const { rows } = await client.query(
    "select id from vault.secrets where name = $1",
    [name],
  );
  if (rows.length > 0)
    await client.query("select vault.update_secret($1, $2)", [
      rows[0].id,
      value,
    ]);
  else await client.query("select vault.create_secret($1, $2)", [value, name]);
}

try {
  await client.connect();
  await client.query("begin");
  if (clear) {
    await client.query(
      "delete from vault.secrets where name in ('servdeck_app_url', 'servdeck_cron_secret')",
    );
    console.log(
      "set-cron-target: cleared; calls still escalate but nothing is pushed for them",
    );
  } else {
    await upsertSecret("servdeck_app_url", origin);
    await upsertSecret("servdeck_cron_secret", secret);
    console.log(
      `set-cron-target: escalations are pushed through ${origin}/api/push/escalations`,
    );
  }
  await client.query("commit");
} catch (err) {
  await client.query("rollback").catch(() => {});
  console.error(`set-cron-target: ${err.message} (code ${err.code ?? "n/a"})`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
