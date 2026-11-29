import { describe, it, expect } from 'vitest'
import { findEnglish } from './helpers/staff-text-scanner'

describe('findEnglish catches', () => {
  it.each([
    ['JSX text', '<h2>Sold out today</h2>', 'Sold out today'],
    ['lowercase JSX text', '<span>min</span>', 'min'],
    ['lowercase text after an expression', '<span>{n} items left</span>', 'items left'],
    ['aria-label', '<button aria-label="Mark ready" />', 'Mark ready'],
    ['placeholder', "<input placeholder={'Search dishes'} />", 'Search dishes'],
    ['sentence literal', "const s = 'Mark sold out'", 'Mark sold out'],
    ['double-quoted sentence', 'const s = "Mark sold out"', 'Mark sold out'],
    ['single-word literal', '{x ? \'Available\' : t.k.soldOut}', 'Available'],
    ['template literal', 'const s = `Due in ${n} min`', 'Due in ${n} min'],
    ['text after a URL on the same line', "const a = 'https://x.com'; const b = 'Mark ready'", 'Mark ready'],
  ])('%s', (_name, source, expected) => {
    expect(findEnglish(source)).toContain(expected)
  })
})

describe('findEnglish ignores', () => {
  it.each([
    ['dictionary lookups', '<h1>{t.kitchen.title}</h1>'],
    ['className strings', '<div className="flex items-center gap-2 Foo bar">{x}</div>'],
    ['import lines', "import { Button } from 'Some Place'\nimport type { Foo } from '@/lib/foo'"],
    ['multi-line imports', "import {\n  a,\n  b,\n} from '@/lib/x'"],
    ['comments', '// Mark sold out here\n/* Sold out today */\nconst a = 1'],
    ['use client', "'use client'"],
    ['key names', "if (e.key === 'Escape' || e.key === 'Enter') close()"],
    ['entities', '<span>&nbsp;</span>'],
    ['numbers and symbols after an expression', '<span>{n} ×</span>'],
    ['language and role codes', "const l = 'en' as const; const m = 'bn'; role === 'manager'"],
    ['generics and calls', 'const [a, setA] = useState<Foo>(bar)'],
    ['arrow functions in JSX props', '<button onClick={() => setOpen(true)}>{t.a}</button>'],
    ['typed props destructuring', 'export function Foo({ a, b }: Props) {\n  return <p>{t.x}</p>\n}'],
    ['object then return', 'const x = { a: 1 }\nreturn (<div>{t.y}</div>)'],
    ['template literal object', 'const o = { title: `${a}`,\n body: `${b}` }'],
    ['ternaries between tags', '<p>{a}</p>{ok ? <b /> : null}<i />'],
  ])('%s', (_name, source) => {
    expect(findEnglish(source)).toEqual([])
  })
})
