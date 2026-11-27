import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  photo: null as string | null,
  deletedRows: [] as { id: string }[],
  removed: [] as string[],
  revalidated: [] as string[],
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: 'r1', role: 'manager' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { photo_path: state.photo }, error: null }) }) }) }),
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
      delete: () => ({
        eq: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: state.deletedRows, error: null }) }) }) }),
      }),
    }),
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          state.removed.push(...paths)
          return { data: [], error: null }
        },
      }),
    },
  }),
}))

import { deleteOptionGroup, removeDishPhoto } from '@/app/app/menu/items/[id]/actions'

const DISH = '0d0d0d0d-0000-4000-8000-000000000001'
const GROUP = '0e0e0e0e-0000-4000-8000-000000000002'

beforeEach(() => {
  state.photo = null
  state.deletedRows = []
  state.removed = []
  state.revalidated = []
})

describe('dish editor actions report what happened', () => {
  it('removes a dish photo and its file', async () => {
    state.photo = `r1/items/${DISH}.png`
    expect(await removeDishPhoto(DISH, {}, new FormData())).toEqual({ message: 'Photo removed' })
    expect(state.removed).toEqual([`r1/items/${DISH}.png`])
    expect(state.revalidated).toEqual([`/app/menu/items/${DISH}`])
  })

  it('says when an option group was already gone', async () => {
    expect(await deleteOptionGroup(DISH, GROUP, {}, new FormData())).toEqual({ error: 'Option group not found' })
  })
})
