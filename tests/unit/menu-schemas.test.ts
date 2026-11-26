import { describe, it, expect } from 'vitest'
import { categorySchema, dishSchema, optionGroupSchema, optionSchema } from '@/lib/menu/schemas'

const CATEGORY = '5f0c7a3e-8a4b-4c1d-9e2f-3a4b5c6d7e8f'
const dish = { categoryId: CATEGORY, nameEn: 'Chicken Biryani', nameBn: '', descriptionEn: '', descriptionBn: '', price: '250' }

describe('categorySchema', () => {
  it('trims names; the Bangla name is optional', () => {
    expect(categorySchema.parse({ nameEn: ' Mains ', nameBn: ' ' })).toEqual({ nameEn: 'Mains', nameBn: '' })
  })

  it('requires an English name', () => {
    const r = categorySchema.safeParse({ nameEn: ' ', nameBn: 'প্রধান খাবার' })
    expect(!r.success && r.error.issues[0].message).toBe('English name is required')
  })
})

describe('dishSchema', () => {
  it('turns the price into poisha', () => {
    expect(dishSchema.parse({ ...dish, price: '250.50' }).price).toBe(25050)
  })

  it('explains a bad price', () => {
    const r = dishSchema.safeParse({ ...dish, price: 'abc' })
    expect(!r.success && r.error.issues[0].message).toBe('Enter a price like 250 or 250.50')
  })

  it('requires a real category', () => {
    const r = dishSchema.safeParse({ ...dish, categoryId: '' })
    expect(!r.success && r.error.issues[0].message).toBe('Pick a category')
  })
})

describe('optionGroupSchema', () => {
  it('parses the choice limits', () => {
    expect(optionGroupSchema.parse({ nameEn: 'Size', nameBn: '', minSelect: '1', maxSelect: '1' })).toEqual({
      nameEn: 'Size',
      nameBn: '',
      minSelect: 1,
      maxSelect: 1,
    })
  })

  it('refuses a minimum above the maximum', () => {
    const r = optionGroupSchema.safeParse({ nameEn: 'Size', nameBn: '', minSelect: '2', maxSelect: '1' })
    expect(!r.success && r.error.issues[0].message).toBe("Minimum choices can't be more than maximum")
  })

  it('refuses a maximum of 0', () => {
    const r = optionGroupSchema.safeParse({ nameEn: 'Size', nameBn: '', minSelect: '0', maxSelect: '0' })
    expect(!r.success && r.error.issues[0].message).toBe('Maximum choices must be 1–20')
  })
})

describe('optionSchema', () => {
  it('turns the extra price into poisha', () => {
    expect(optionSchema.parse({ nameEn: 'Large', nameBn: 'বড়', priceDelta: '50' })).toEqual({
      nameEn: 'Large',
      nameBn: 'বড়',
      priceDelta: 5000,
    })
  })

  it('explains a bad extra price', () => {
    const r = optionSchema.safeParse({ nameEn: 'Large', nameBn: '', priceDelta: '-5' })
    expect(!r.success && r.error.issues[0].message).toBe('Enter an extra price like 0, 20 or 20.50')
  })
})
