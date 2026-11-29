import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string; details?: string }

const state = vi.hoisted(() => ({
  mode: 'fake' as 'fake' | 'live' | null,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcResult: {} as Record<string, { data: unknown; error: DbError | null }>,
  tables: {} as Record<string, unknown>,
  uploads: [] as { bucket: string; path: string }[],
  uploadFailure: null as null | { ok: false; message: string; rateLimited?: true; refused?: true },
  removed: [] as { bucket: string; paths: string[] }[],
  after: [] as (() => unknown)[],
  ran: [] as string[],
  swept: [] as string[],
  redirected: null as string | null,
  revalidated: [] as string[],
  invalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
}))
vi.mock('@/lib/cache', () => ({
  CUSTOMER_MENU_TAG: 'customer-menu',
  STAFF_MENU_TAG: 'staff-menu',
  invalidateTag: (...tags: string[]) => {
    state.invalidated.push(...tags)
  },
}))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    state.redirected = url
    throw new Error('NEXT_REDIRECT')
  },
}))
vi.mock('next/server', () => ({
  after: (task: () => unknown) => {
    state.after.push(task)
  },
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: '0b0b0b0b-0000-4000-8000-000000000001', role: 'manager' }),
}))
vi.mock('@/lib/ai/config', () => ({ aiMode: async () => state.mode }))
vi.mock('@/lib/ai/run-import', () => ({
  runMenuImport: async (id: string) => {
    state.ran.push(id)
  },
}))
vi.mock('@/lib/ai/import-cleanup', () => ({
  removeStaleImportPhotos: async (restaurantId: string) => {
    state.swept.push(restaurantId)
  },
}))
vi.mock('@/lib/storage', () => ({
  uploadImportImage: async (...args: unknown[]) => {
    const [, bucket, restaurantId, image] = args as [unknown, string, string, { ext: string }]
    if (state.uploadFailure) return state.uploadFailure
    const path = `${restaurantId}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.${image.ext}`
    state.uploads.push({ bucket, path })
    return { ok: true, path }
  },
  removeImages: async (...args: unknown[]) => {
    state.removed.push({ bucket: args[1] as string, paths: args[2] as string[] })
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return state.rpcResult[fn] ?? { data: null, error: null }
    },
    from: (table: string) => {
      const result = { data: state.tables[table] ?? null, error: null }
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => unknown) => resolve(result),
      }
      return chain
    },
  }),
}))

import {
  applyMenuImport,
  discardMenuImport,
  pollMenuImport,
  removeImportPhotos,
  startMenuImport,
  uploadImportPhoto,
} from '@/app/app/menu/import/actions'
import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { AI_IMPORT_DISABLED_MESSAGE, UPLOAD_RATE_MESSAGE } from '@/lib/limits'
import { toApplyPayload } from '@/lib/menu-import/apply'
import { toReviewDraft } from '@/lib/menu-import/draft'
import { confirmDishPrice, editDish } from '@/lib/menu-import/edit'
import { AI_NOT_SET_UP, DRAFT_UNREADABLE, NO_PHOTOS, TOO_MANY_PHOTOS } from '@/lib/menu-import/status'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'
const ID = '1c1c1c1c-0000-4000-8000-000000000001'
const PATH_1 = `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`
const PATH_2 = `${RID}/imports/1e4a9b63-7c2f-4d2b-8a4f-3c9d6e8f0b21.jpg`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
const fixed = confirmDishPrice(editDish(toReviewDraft(FAKE_MENU), 'c0-d1', { price: '220' }), 'c1-d1')

function photoForm(bytes: Uint8Array<ArrayBuffer>) {
  const form = new FormData()
  form.set('photo', new File([bytes], 'menu.png'))
  return form
}

function draftForm(value: string) {
  const form = new FormData()
  form.set('draft', value)
  return form
}

beforeEach(() => {
  state.mode = 'fake'
  state.rpc = []
  state.rpcResult = {}
  state.tables = {}
  state.uploads = []
  state.uploadFailure = null
  state.removed = []
  state.after = []
  state.ran = []
  state.swept = []
  state.redirected = null
  state.revalidated = []
  state.invalidated = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('uploadImportPhoto', () => {
  it("puts one photo into the restaurant's imports/ folder of the private bucket", async () => {
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({ path: PATH_1 })
    expect(state.uploads).toEqual([{ bucket: 'menu-imports', path: PATH_1 }])
  })

  it("removes the restaurant's leftover import photos after the response", async () => {
    await uploadImportPhoto(photoForm(PNG))
    expect(state.swept).toEqual([])
    await Promise.all(state.after.map((task) => task()))
    expect(state.swept).toEqual([RID])
  })

  it('refuses a file that is not a JPEG, PNG or WebP', async () => {
    expect(await uploadImportPhoto(photoForm(new Uint8Array([1, 2, 3])))).toEqual({
      error: 'Upload a JPEG, PNG or WebP image',
    })
    expect(state.uploads).toEqual([])
  })

  it('says when there were too many uploads', async () => {
    state.uploadFailure = { ok: false, message: 'upload rate limit', rateLimited: true }
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({ error: UPLOAD_RATE_MESSAGE })
  })

  it("words the bucket policy's refusal: AI import switched off, or too many photos waiting", async () => {
    state.uploadFailure = { ok: false, message: 'new row violates row-level security policy', refused: true }
    state.rpcResult.get_menu_import_quota = { data: { enabled: false, limit: 5, used: 0, activeId: null }, error: null }
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({ error: AI_IMPORT_DISABLED_MESSAGE })
    state.rpcResult.get_menu_import_quota = { data: { enabled: true, limit: 5, used: 0, activeId: null }, error: null }
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({
      error: 'Too many menu photos are waiting. Add or discard the imports you started, or try again in an hour.',
    })
  })

  it('does nothing while AI import is not set up', async () => {
    state.mode = null
    expect(await uploadImportPhoto(photoForm(PNG))).toEqual({ error: AI_NOT_SET_UP })
    expect(state.uploads).toEqual([])
  })
})

describe('startMenuImport', () => {
  it('creates the import, reads it after the response and opens its page', async () => {
    state.rpcResult.create_menu_import = { data: ID, error: null }
    await expect(startMenuImport([PATH_1, PATH_2])).rejects.toThrow('NEXT_REDIRECT')
    expect(state.rpc).toEqual([
      { fn: 'create_menu_import', args: { p_restaurant_id: RID, p_image_paths: [PATH_1, PATH_2] } },
    ])
    expect(state.redirected).toBe(`/app/menu/import/${ID}`)
    expect(state.ran).toEqual([])
    await state.after[0]()
    expect(state.ran).toEqual([ID])
    await state.after[1]()
    expect(state.swept).toEqual([RID])
  })

  it("refuses photos outside the restaurant's imports/ folder without calling the database", async () => {
    expect(
      await startMenuImport([`0c0c0c0c-0000-4000-8000-000000000002/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`]),
    ).toEqual({ error: NO_PHOTOS })
    expect(await startMenuImport([])).toEqual({ error: NO_PHOTOS })
    expect(state.rpc).toEqual([])
  })

  it('refuses more than five photos', async () => {
    const six = [0, 1, 2, 3, 4, 5].map((n) => `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a1${n}.png`)
    expect(await startMenuImport(six)).toEqual({ error: TOO_MANY_PHOTOS })
    expect(state.rpc).toEqual([])
  })

  it('does nothing while AI import is not set up', async () => {
    state.mode = null
    expect(await startMenuImport([PATH_1])).toEqual({ error: AI_NOT_SET_UP })
    expect(state.rpc).toEqual([])
  })

  it('removes the photos and explains a refusal', async () => {
    state.rpcResult.create_menu_import = {
      data: null,
      error: { code: 'P0001', message: 'limit_ai_imports', details: '5' },
    }
    expect(await startMenuImport([PATH_1, PATH_2])).toEqual({
      error:
        "Your plan allows 5 AI menu imports a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    })
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: [PATH_1, PATH_2] }])
    expect(state.after).toEqual([])
  })

  it('keeps the photos when another request already started an import with them (a double submit)', async () => {
    state.rpcResult.create_menu_import = { data: null, error: { code: 'P0001', message: 'import_in_progress' } }
    expect(await startMenuImport([PATH_1, PATH_2])).toEqual({
      error: 'A menu import is already running. Wait for it to finish.',
    })
    expect(state.removed).toEqual([])
  })
})

describe('removeImportPhotos', () => {
  it("removes only this restaurant's import photos", async () => {
    await removeImportPhotos([PATH_1])
    await removeImportPhotos([`${RID}/items/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`])
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: [PATH_1] }])
  })

  it("removes at most one import's worth (5) per call", async () => {
    const seven = [0, 1, 2, 3, 4, 5, 6].map((n) => `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a1${n}.png`)
    await removeImportPhotos(seven)
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: seven.slice(0, 5) }])
  })
})

describe('pollMenuImport', () => {
  it('reads the status for the progress page and notices a stuck import', async () => {
    state.tables.menu_imports = { status: 'ready', created_at: new Date().toISOString(), started_at: null }
    expect(await pollMenuImport(ID)).toEqual({ status: 'ready', stale: false })
    state.tables.menu_imports = {
      status: 'processing',
      created_at: '2020-01-01T00:00:00Z',
      started_at: '2020-01-01T00:00:05Z',
    }
    expect(await pollMenuImport(ID)).toEqual({ status: 'processing', stale: true })
    expect(await pollMenuImport('nope')).toBeNull()
  })
})

describe('applyMenuImport', () => {
  it('adds the reviewed draft in one RPC, removes the photos, refreshes the menus and shows the result', async () => {
    state.tables.menu_categories = []
    state.rpcResult.apply_menu_import = { data: { categories: 2, dishes: 4, imagePaths: [PATH_1] }, error: null }
    await expect(applyMenuImport(ID, {}, draftForm(JSON.stringify(fixed)))).rejects.toThrow('NEXT_REDIRECT')
    const payload = toApplyPayload(fixed, [])
    expect(payload.ok).toBe(true)
    expect(state.rpc).toEqual([
      { fn: 'apply_menu_import', args: { p_import_id: ID, p_payload: payload.ok ? payload.payload : null } },
    ])
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: [PATH_1] }])
    expect(state.invalidated).toEqual(['customer-menu', 'staff-menu'])
    expect(state.revalidated).toEqual(['/app/menu'])
    expect(state.redirected).toBe(`/app/menu/import/${ID}`)
  })

  it('with dish photos waiting, hands back each dish’s new id by draft key instead of leaving the page', async () => {
    state.tables.menu_categories = []
    const ids = ['a', 'b', 'c', 'd'].map((n) => `${n}0000000-0000-4000-8000-000000000000`)
    state.rpcResult.apply_menu_import = { data: { categories: 2, dishes: 4, imagePaths: [PATH_1], dishIds: ids }, error: null }
    const form = draftForm(JSON.stringify(fixed))
    form.set('withPhotos', '1')
    expect(await applyMenuImport(ID, {}, form)).toEqual({
      message: 'Added 4 dishes to your menu.',
      dishIds: { 'c0-d0': ids[0], 'c0-d1': ids[1], 'c1-d0': ids[2], 'c1-d1': ids[3] },
    })
    expect(state.redirected).toBeNull()
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: [PATH_1] }])
    expect(state.invalidated).toEqual(['customer-menu', 'staff-menu'])
  })

  it('still leaves the page when the database gives back no dish ids', async () => {
    state.tables.menu_categories = []
    state.rpcResult.apply_menu_import = { data: { categories: 2, dishes: 4, imagePaths: [] }, error: null }
    const form = draftForm(JSON.stringify(fixed))
    form.set('withPhotos', '1')
    await expect(applyMenuImport(ID, {}, form)).rejects.toThrow('NEXT_REDIRECT')
  })

  it('will not send a draft with prices still to check', async () => {
    state.tables.menu_categories = []
    expect(await applyMenuImport(ID, {}, draftForm(JSON.stringify(toReviewDraft(FAKE_MENU))))).toEqual({
      error: 'Fix 2 lines before adding the dishes to your menu.',
    })
    expect(state.rpc).toEqual([])
  })

  it('refuses a draft it cannot read', async () => {
    expect(await applyMenuImport(ID, {}, draftForm('{'))).toEqual({ error: DRAFT_UNREADABLE })
    expect(await applyMenuImport(ID, {}, draftForm('{"version": 2}'))).toEqual({ error: DRAFT_UNREADABLE })
    expect(state.rpc).toEqual([])
  })

  it('says when the import was already added', async () => {
    state.tables.menu_categories = []
    state.rpcResult.apply_menu_import = { data: null, error: { code: 'P0001', message: 'import_already_applied' } }
    expect(await applyMenuImport(ID, {}, draftForm(JSON.stringify(fixed)))).toEqual({
      error: 'These dishes were already added to your menu.',
    })
    expect(state.redirected).toBeNull()
    expect(state.invalidated).toEqual([])
  })
})

describe('discardMenuImport', () => {
  it('discards a ready import and removes its photos', async () => {
    state.rpcResult.discard_menu_import = { data: [PATH_1], error: null }
    await expect(discardMenuImport(ID, {}, new FormData())).rejects.toThrow('NEXT_REDIRECT')
    expect(state.rpc).toEqual([{ fn: 'discard_menu_import', args: { p_import_id: ID } }])
    expect(state.removed).toEqual([{ bucket: 'menu-imports', paths: [PATH_1] }])
    expect(state.redirected).toBe('/app/menu/import')
  })

  it('explains why an import cannot be discarded', async () => {
    state.rpcResult.discard_menu_import = { data: null, error: { code: 'P0001', message: 'import_wrong_status' } }
    expect(await discardMenuImport(ID, {}, new FormData())).toEqual({ error: 'This import can no longer be changed.' })
  })
})
