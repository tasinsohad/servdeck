import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  rpcArgs: null as unknown,
  rpcResult: { data: 'd1d1d1d1-0000-4000-8000-000000000001', error: null } as {
    data: string | null
    error: { code?: string; message: string; details?: string } | null
  },
  uploaded: [] as string[],
  uploadError: null as { message: string } | null,
  photoUpdate: { error: null } as { error: { message: string } | null },
  usage: { usedBytes: 0, quotaMb: 50 },
  removed: [] as string[],
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1r1r1r1-0000-4000-8000-000000000001', role: 'manager' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      if (name === 'get_storage_usage') return { data: state.usage, error: null }
      state.rpcArgs = { name, args }
      return state.rpcResult
    },
    from: () => ({ update: () => ({ eq: () => ({ eq: async () => state.photoUpdate }) }) }),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          if (state.uploadError) return { error: state.uploadError }
          state.uploaded.push(path)
          return { error: null }
        },
        remove: async (paths: string[]) => {
          state.removed.push(...paths)
          return { error: null }
        },
      }),
    },
  }),
}))

import { addDish } from '@/app/app/menu/actions'

const CATEGORY = '5f0c7a3e-8a4b-4c1d-9e2f-3a4b5c6d7e8f'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

function form(extra: Record<string, string | Blob> = {}) {
  const data = new FormData()
  const base = { categoryId: CATEGORY, nameEn: 'Biryani', nameBn: '', descriptionEn: '', descriptionBn: 'সুস্বাদু', price: '250' }
  for (const [key, value] of Object.entries({ ...base, ...extra })) data.set(key, value)
  return data
}
const GROUPS = JSON.stringify([
  { nameEn: 'Size', nameBn: '', minSelect: '1', maxSelect: '1', options: [{ nameEn: 'Regular', nameBn: '', priceDelta: '0' }] },
])

beforeEach(() => {
  state.rpcArgs = null
  state.rpcResult = { data: 'd1d1d1d1-0000-4000-8000-000000000001', error: null }
  state.uploaded = []
  state.uploadError = null
  state.photoUpdate = { error: null }
  state.usage = { usedBytes: 0, quotaMb: 50 }
  state.removed = []
})

describe('addDish', () => {
  it('creates the dish with its groups in one call', async () => {
    const result = await addDish({}, form({ groups: GROUPS }))
    expect(result.message).toBe('Added Biryani')
    expect(result.next?.href).toBe('/app/menu/items/d1d1d1d1-0000-4000-8000-000000000001#options')
    const call = state.rpcArgs as { name: string; args: { p_restaurant_id: string; p_dish: Record<string, unknown>; p_groups: unknown[] } }
    expect(call.name).toBe('create_dish_with_options')
    expect(call.args.p_dish).toMatchObject({ category_id: CATEGORY, name_en: 'Biryani', description_bn: 'সুস্বাদু', price: 25000 })
    expect(call.args.p_groups).toEqual([
      { name_en: 'Size', name_bn: '', min_select: 1, max_select: 1, options: [{ name_en: 'Regular', name_bn: '', price_delta: 0 }] },
    ])
  })

  it('works with no groups and no photo, like before', async () => {
    const result = await addDish({}, form())
    expect(result.message).toBe('Added Biryani')
    expect((state.rpcArgs as { args: { p_groups: unknown[] } }).args.p_groups).toEqual([])
    expect(state.uploaded).toEqual([])
  })

  it('keeps the typed values when a group is invalid, and creates nothing', async () => {
    const bad = JSON.stringify([{ nameEn: '', nameBn: '', minSelect: '0', maxSelect: '1', options: [] }])
    const result = await addDish({}, form({ groups: bad }))
    expect(result.error).toBe('Option group 1: Group name is required')
    expect(result.values?.nameEn).toBe('Biryani')
    expect(result.values?.groups).toBe(bad)
    expect(state.rpcArgs).toBeNull()
  })

  it('refuses a bad photo before creating anything', async () => {
    const result = await addDish({}, form({ photo: new File(['not an image'], 'a.txt', { type: 'text/plain' }) }))
    expect(result.error).toBe('Upload a JPEG, PNG or WebP image')
    expect(state.rpcArgs).toBeNull()
  })

  it('says how many dishes the plan allows', async () => {
    state.rpcResult = { data: null, error: { code: 'P0001', message: 'limit_dishes', details: '30' } }
    const result = await addDish({}, form())
    expect(result.error).toBe('Your plan allows 30 dishes. Delete dishes you no longer serve, or contact Servdeck support for more.')
    expect(result.values?.nameEn).toBe('Biryani')
  })

  it('uploads the photo into the restaurant items folder', async () => {
    const result = await addDish({}, form({ photo: new File([PNG], 'a.png', { type: 'image/png' }) }))
    expect(result.message).toBe('Added Biryani')
    expect(state.uploaded).toHaveLength(1)
    expect(state.uploaded[0]).toMatch(/^r1r1r1r1-0000-4000-8000-000000000001\/items\/[0-9a-f-]+\.png$/)
  })

  it('keeps the dish when only the photo fails, and links to the editor', async () => {
    state.usage = { usedBytes: 60 * 1048576, quotaMb: 50 }
    const result = await addDish({}, form({ photo: new File([PNG], 'a.png', { type: 'image/png' }) }))
    expect(result.error).toBeUndefined()
    expect(result.message).toMatch(/^Added Biryani, but the photo didn't upload: .*photo storage \(50 MB\) is full/)
    expect(result.next?.href).toBe('/app/menu/items/d1d1d1d1-0000-4000-8000-000000000001')
  })

  it('removes the uploaded file when saving its path fails', async () => {
    state.photoUpdate = { error: { message: 'boom' } }
    const result = await addDish({}, form({ photo: new File([PNG], 'a.png', { type: 'image/png' }) }))
    expect(result.message).toMatch(/^Added Biryani, but the photo didn't upload: /)
    expect(state.removed).toEqual(state.uploaded)
  })
})
