import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  stale: { data: [] as unknown, error: null as null | { code: string } },
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  removed: [] as { bucket: string; paths: string[] }[],
  removeError: null as null | { message: string },
  crash: false,
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (state.crash) throw new Error('fetch failed')
      state.rpc.push({ fn, args })
      return state.stale
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          state.removed.push({ bucket, paths })
          return { data: [], error: state.removeError }
        },
      }),
    },
  }),
}))

import { removeImportPhotosAsServer, removeStaleImportPhotos } from '@/lib/ai/import-cleanup'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'
const OWN = `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.jpg`
const OWN_2 = `${RID}/imports/1e4a9b63-7c2f-4d2b-8a4f-3c9d6e8f0b21.png`

beforeEach(() => {
  state.stale = { data: [], error: null }
  state.rpc = []
  state.removed = []
  state.removeError = null
  state.crash = false
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('removeStaleImportPhotos', () => {
  it('removes the photos menu_import_stale_objects lists, from the menu-imports bucket', async () => {
    state.stale = { data: [OWN, OWN_2], error: null }
    await removeStaleImportPhotos(RID)
    expect(state.rpc).toEqual([{ fn: 'menu_import_stale_objects', args: { p_restaurant_id: RID } }])
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: [OWN, OWN_2] }])
  })

  it("only ever removes this restaurant's import photos", async () => {
    state.stale = {
      data: [OWN, `0c0c0c0c-0000-4000-8000-000000000002/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.jpg`, `${RID}/items/x.jpg`],
      error: null,
    }
    await removeStaleImportPhotos(RID)
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: [OWN] }])
  })

  it('does nothing when nothing is stale or the list cannot be read', async () => {
    await removeStaleImportPhotos(RID)
    state.stale = { data: null, error: { code: '42501' } }
    await removeStaleImportPhotos(RID)
    state.stale = { data: 'nope', error: null }
    await removeStaleImportPhotos(RID)
    expect(state.removed).toEqual([])
  })

  it('never throws', async () => {
    state.crash = true
    await expect(removeStaleImportPhotos(RID)).resolves.toBeUndefined()
    state.crash = false
    state.stale = { data: [OWN], error: null }
    state.removeError = { message: 'storage down' }
    await expect(removeStaleImportPhotos(RID)).resolves.toBeUndefined()
  })
})

describe('removeImportPhotosAsServer', () => {
  it("removes at most one import's photos", async () => {
    const seven = Array.from({ length: 7 }, (_, n) => `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a1${n}.jpg`)
    await removeImportPhotosAsServer(seven)
    await removeImportPhotosAsServer([])
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: seven.slice(0, 5) }])
  })
})
