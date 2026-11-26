import { describe, it, expect } from 'vitest'
import { formFields, formKey, formValues } from '@/lib/forms'

function form(entries: [string, string | File][]) {
  const f = new FormData()
  for (const [key, value] of entries) f.append(key, value)
  return f
}

describe('formValues', () => {
  it('keeps the submitted text fields', () => {
    expect(formValues(form([['name', 'Cafe'], ['defaultWaitMinutes', '0']]))).toEqual({
      name: 'Cafe',
      defaultWaitMinutes: '0',
    })
  })

  it('skips files and React action fields', () => {
    const values = formValues(form([['photo', new File(['x'], 'x.png')], ['$ACTION_ID_abc', ''], ['nameEn', 'Tea']]))
    expect(values).toEqual({ nameEn: 'Tea' })
  })
})

describe('formFields', () => {
  it('reads the named fields; missing fields and files become empty strings', () => {
    const f = form([['nameEn', ' Tea '], ['photo', new File(['x'], 'x.png')]])
    expect(formFields(f, ['nameEn', 'nameBn', 'photo'])).toEqual({ nameEn: ' Tea ', nameBn: '', photo: '' })
  })
})

describe('formKey', () => {
  it('follows the initial values until an action hands values back', () => {
    expect(formKey({})).toBe('initial:null')
    expect(formKey({ message: 'Saved' }, { name: 'Cafe' })).toBe('initial:{"name":"Cafe"}')
  })

  it('changes whenever the returned values change', () => {
    const a = formKey({ error: 'Bad price', values: { price: 'abc' } }, { price: 1 })
    const b = formKey({ error: 'Bad price', values: { price: 'abd' } }, { price: 1 })
    expect(a).toBe('values:{"price":"abc"}')
    expect(a).not.toBe(b)
  })
})
