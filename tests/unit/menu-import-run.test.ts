import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  claim: null as unknown,
  crash: false,
  files: {} as Record<string, number[]>,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  buckets: [] as string[],
  removed: [] as string[][],
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/ai/reader', () => ({ menuReader: async () => null }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (state.crash) throw new Error('fetch failed')
      state.rpc.push({ fn, args })
      return fn === 'claim_menu_import' ? { data: state.claim, error: null } : { data: true, error: null }
    },
    storage: {
      from: (bucket: string) => {
        state.buckets.push(bucket)
        return {
          download: async (path: string) => {
            const bytes = state.files[path]
            return bytes
              ? { data: new Blob([new Uint8Array(bytes)]), error: null }
              : { data: null, error: { message: 'Object not found' } }
          },
          remove: async (paths: string[]) => {
            state.removed.push(paths)
            return { data: [], error: null }
          },
        }
      },
    },
  }),
}))

import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { runMenuImport } from '@/lib/ai/run-import'
import type { ExtractionResult, MenuImage, MenuReader } from '@/lib/ai/types'
import { toReviewDraft } from '@/lib/menu-import/draft'

const ID = '1c1c1c1c-0000-4000-8000-000000000001'
const RID = '0b0b0b0b-0000-4000-8000-000000000001'
const PNG_PATH = `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`
const JPG_PATH = `${RID}/imports/1e4a9b63-7c2f-4d2b-8a4f-3c9d6e8f0b21.jpg`
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]
const JPG = [0xff, 0xd8, 0xff, 0xe0, 3, 4]
const USAGE = {
  model: 'claude-opus-5-5',
  inputTokens: 5200,
  outputTokens: 1800,
  cacheReadTokens: 0,
  cacheWriteTokens: 900,
}

function reader(result: ExtractionResult, extra: Partial<MenuReader> = {}) {
  const seen: MenuImage[][] = []
  const menuReader: MenuReader = {
    mode: 'live',
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    read: async (images) => {
      seen.push(images)
      return result
    },
    ...extra,
  }
  return { menuReader, seen }
}

beforeEach(() => {
  state.claim = { restaurantId: RID, imagePaths: [PNG_PATH, JPG_PATH] }
  state.crash = false
  state.files = { [PNG_PATH]: PNG, [JPG_PATH]: JPG }
  state.rpc = []
  state.buckets = []
  state.removed = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const finish = () => state.rpc.find((call) => call.fn === 'finish_menu_import')?.args

describe('runMenuImport', () => {
  it('claims the import, sends the photos in order and stores the review draft with its usage', async () => {
    const { menuReader, seen } = reader({ ok: true, menu: FAKE_MENU, usage: USAGE })
    await runMenuImport(ID, menuReader)
    expect(state.rpc[0]).toEqual({ fn: 'claim_menu_import', args: { p_import_id: ID } })
    expect(seen[0]).toEqual([
      { data: Buffer.from(PNG).toString('base64'), mediaType: 'image/png' },
      { data: Buffer.from(JPG).toString('base64'), mediaType: 'image/jpeg' },
    ])
    expect(finish()).toEqual({
      p_import_id: ID,
      p_result: toReviewDraft(FAKE_MENU),
      p_usage: { provider: 'anthropic', ...USAGE },
    })
    expect(state.removed).toEqual([])
    expect(new Set(state.buckets)).toEqual(new Set(['menu-imports']))
  })

  it('records the provider and configured model when the reader reports no usage (the canned reader)', async () => {
    const { menuReader } = reader({ ok: true, menu: FAKE_MENU, usage: null }, { mode: 'fake', provider: 'fake', model: null })
    await runMenuImport(ID, menuReader)
    expect(finish()).toEqual({ p_import_id: ID, p_result: toReviewDraft(FAKE_MENU), p_usage: { provider: 'fake', model: null } })
  })

  it('does nothing when there is nothing to claim', async () => {
    state.claim = null
    const { menuReader, seen } = reader({ ok: true, menu: FAKE_MENU, usage: null })
    await runMenuImport(ID, menuReader)
    expect(state.rpc.map((call) => call.fn)).toEqual(['claim_menu_import'])
    expect(seen).toEqual([])
  })

  it('fails with photos_missing when a photo is gone, without calling the reader', async () => {
    delete state.files[JPG_PATH]
    const { menuReader, seen } = reader({ ok: true, menu: FAKE_MENU, usage: null })
    await runMenuImport(ID, menuReader)
    expect(seen).toEqual([])
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'photos_missing' })
    expect(state.removed).toEqual([[PNG_PATH, JPG_PATH]])
  })

  it('fails with photos_missing when a file is not really an image', async () => {
    state.files[JPG_PATH] = [0x3c, 0x68, 0x74, 0x6d, 0x6c]
    const { menuReader } = reader({ ok: true, menu: FAKE_MENU, usage: null })
    await runMenuImport(ID, menuReader)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'photos_missing' })
  })

  it("stores the reader's failure code with its usage and removes the photos", async () => {
    const { menuReader } = reader({ ok: false, error: 'refused', usage: USAGE })
    await runMenuImport(ID, menuReader)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'refused', p_usage: { provider: 'anthropic', ...USAGE } })
    expect(state.removed).toEqual([[PNG_PATH, JPG_PATH]])
  })

  it('records a crash of the reader as failed', async () => {
    const { menuReader } = reader({ ok: true, menu: FAKE_MENU, usage: null })
    menuReader.read = async () => {
      throw new Error('socket hang up')
    }
    await runMenuImport(ID, menuReader)
    expect(finish()).toEqual({
      p_import_id: ID,
      p_error: 'failed',
      p_usage: { provider: 'anthropic', model: 'claude-opus-5-5' },
    })
  })

  it('fails with no_dishes when the reader found none', async () => {
    const { menuReader } = reader({ ok: true, menu: { ...FAKE_MENU, categories: [] }, usage: USAGE })
    await runMenuImport(ID, menuReader)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'no_dishes', p_usage: { provider: 'anthropic', ...USAGE } })
  })

  it('fails with not_set_up when no reader is configured (explicitly or by the configuration)', async () => {
    await runMenuImport(ID, null)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'not_set_up' })
    state.rpc = []
    await runMenuImport(ID)
    expect(finish()).toEqual({ p_import_id: ID, p_error: 'not_set_up' })
  })

  it('never throws, even when the database call does', async () => {
    state.crash = true
    await expect(runMenuImport(ID, null)).resolves.toBeUndefined()
    expect(console.error).toHaveBeenCalledWith('menu import run failed', 'Error')
  })
})
