// Arguments of `npm run admin:add`:
//   npm run admin:add -- <email> <owner|support>
//   npm run admin:add -- --remove <email>

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USAGE = 'usage: npm run admin:add -- <email> <owner|support>   |   npm run admin:add -- --remove <email>'

/**
 * @param {string[]} argv
 * @returns {{ ok: true, mode: 'add', email: string, role: 'owner' | 'support' }
 *   | { ok: true, mode: 'remove', email: string }
 *   | { ok: false, error: string }}
 */
export function parseAdminArgs(argv) {
  if (argv[0] === '--remove') {
    const email = (argv[1] ?? '').trim().toLowerCase()
    return argv.length === 2 && EMAIL.test(email) ? { ok: true, mode: 'remove', email } : { ok: false, error: USAGE }
  }
  const email = (argv[0] ?? '').trim().toLowerCase()
  const role = argv[1]
  if (argv.length !== 2 || !EMAIL.test(email) || (role !== 'owner' && role !== 'support')) {
    return { ok: false, error: USAGE }
  }
  // Logins shaped like 8801XXXXXXXXX@… are reserved for staff accounts.
  if (/^8801[3-9][0-9]{8}@/.test(email)) return { ok: false, error: 'admin:add: that email is reserved for staff logins' }
  return { ok: true, mode: 'add', email, role }
}
