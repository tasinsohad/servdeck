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
    ['a commit before the final rollback', 'begin;\nselect 1;\ncommit;\nrollback;\n'],
    ['an end then a second transaction', 'begin;\ninsert into t values (1);\nend;\nbegin;\nrollback;\n'],
    ['a second transaction after rollback', 'begin;\nselect 1;\nrollback;\nbegin;\nrollback;\n'],
  ])('rejects a file with %s', (_name, sql) => {
    expect(isWrappedInRollback(sql)).toBe(false)
  })

  it('ignores commit inside a dollar-quoted body or a string literal', () => {
    const sql = "begin;\ncreate function f() returns void language plpgsql as $$ begin commit; end $$;\nselect 'commit; it''s fine';\nrollback;\n"
    expect(isWrappedInRollback(sql)).toBe(true)
  })

  it('does not let a block-comment marker inside a line comment swallow code', () => {
    expect(isWrappedInRollback('begin;\n-- see /* note\nselect 1;\nrollback;\n')).toBe(true)
    expect(isWrappedInRollback('begin;\n-- see /* note\ncommit;\nrollback;\n')).toBe(false)
  })

  it('accepts end/commit words that are not statement starts', () => {
    expect(isWrappedInRollback('begin;\nselect case when true then 1 else 2 end;\nrollback;\n')).toBe(true)
    expect(isWrappedInRollback('begin;\nselect 1 as "end";\nrollback;\n')).toBe(true)
  })

  it('accepts a commit inside a tagged dollar-quoted body', () => {
    const sql = 'begin;\ncreate function f() returns void language plpgsql as $t1$ begin commit; end $t1$;\nrollback;\n'
    expect(isWrappedInRollback(sql)).toBe(true)
  })
})
