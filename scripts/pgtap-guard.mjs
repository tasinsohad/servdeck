// Every pgTAP file runs against the shared hosted dev database, so it must undo itself.

/**
 * True when the SQL, ignoring comments and whitespace, starts with `begin;` and ends with `rollback;`.
 * @param {string} sql
 * @returns {boolean}
 */
export function isWrappedInRollback(sql) {
  const body = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .trim()
    .toLowerCase()
  return /^begin\s*;/.test(body) && /(^|;)\s*rollback\s*;$/.test(body)
}
