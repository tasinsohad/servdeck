import { describe, it, expect } from 'vitest'
import { isWrappedInRollback } from '../../scripts/pgtap-guard.mjs'

describe('isWrappedInRollback', () => {
  it('accepts a file wrapped in begin; … rollback;', () => {
    expect(isWrappedInRollback('begin;\nselect plan(1);\nselect pass();\nrollback;\n')).toBe(true)
  })

  it('ignores comments, blank lines and letter case around the wrapper', () => {
    const sql = '-- RLS tests\n\n/* fixtures below */\nBEGIN;\nselect 1;\nROLLBACK;\n-- done\n'
    expect(isWrappedInRollback(sql)).toBe(true)
  })

  it.each([
    ['no rollback', 'begin;\nselect 1;\n'],
    ['a commit at the end', 'begin;\nselect 1;\ncommit;\n'],
    ['a statement before begin', 'select 1;\nbegin;\nrollback;\n'],
    ['begin only inside a comment', '/* begin; */\nselect 1;\nrollback;\n'],
    ['a statement after rollback', 'begin;\nrollback;\nselect 1;\n'],
  ])('rejects a file with %s', (_name, sql) => {
    expect(isWrappedInRollback(sql)).toBe(false)
  })
})
