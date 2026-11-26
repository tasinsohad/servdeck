// Every pgTAP file runs against the shared hosted dev database, so it must undo itself.

/**
 * Removes comments, dollar-quoted bodies and string literals in one left-to-right pass,
 * so a comment marker inside a string (or the reverse) never confuses the result.
 * @param {string} sql
 * @returns {string}
 */
function stripNonCode(sql) {
  let out = ''
  let i = 0
  while (i < sql.length) {
    const rest = sql.slice(i)
    let m
    if (rest.startsWith('--')) {
      const end = sql.indexOf('\n', i)
      i = end === -1 ? sql.length : end
      out += ' '
    } else if (rest.startsWith('/*')) {
      const end = sql.indexOf('*/', i + 2)
      i = end === -1 ? sql.length : end + 2
      out += ' '
    } else if ((m = /^\$(?:[a-z_][a-z0-9_]*)?\$/i.exec(rest))) {
      const end = sql.indexOf(m[0], i + m[0].length)
      i = end === -1 ? sql.length : end + m[0].length
      out += ' '
    } else if (rest[0] === "'") {
      i++
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") i += 2
        else if (sql[i] === "'") { i++; break }
        else i++
      }
      out += ' '
    } else {
      out += sql[i++]
    }
  }
  return out
}

/**
 * True when the SQL, ignoring comments and literals, is one transaction that starts with
 * `begin;`, ends with `rollback;` and has no other transaction control in between.
 * @param {string} sql
 * @returns {boolean}
 */
export function isWrappedInRollback(sql) {
  const statements = stripNonCode(sql)
    .split(';')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (statements.length < 2) return false
  const first = statements[0]
  const last = statements[statements.length - 1]
  if (!/^(begin|start\s+transaction)\b/.test(first) || !/^rollback$/.test(last)) return false
  const forbidden = /^(commit|end|abort|rollback|begin|start\s+transaction|prepare\s+transaction)\b/
  return !statements.slice(1, -1).some((s) => forbidden.test(s))
}
