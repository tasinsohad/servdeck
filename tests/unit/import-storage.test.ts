import { describe, it, expect, vi } from 'vitest'
import { imagePath } from '@/lib/images'
import { ownImportPaths } from '@/lib/menu-import/status'
import { removeImages, uploadImportImage } from '@/lib/storage'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'
const PNG = { bytes: new Uint8Array([0x89, 0x50]), contentType: 'image/png' as const, ext: 'png' as const }

function client(
  options: { removeError?: { message: string }; uploadError?: { message: string; status?: number }; slot?: boolean } = {},
) {
  const removed: { bucket: string; paths: string[] }[] = []
  const uploaded: { bucket: string; path: string; contentType: string }[] = []
  const supabase = {
    rpc: async () => ({ data: options.slot ?? true, error: null }),
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          removed.push({ bucket, paths })
          return { data: [], error: options.removeError ?? null }
        },
        upload: async (path: string, _bytes: Uint8Array, opts: { contentType: string }) => {
          uploaded.push({ bucket, path, contentType: opts.contentType })
          return { data: options.uploadError ? null : { path }, error: options.uploadError ?? null }
        },
      }),
    },
  }
  return { supabase: supabase as unknown as Parameters<typeof removeImages>[0], removed, uploaded }
}

describe('import photo storage', () => {
  it("imagePath writes import photos where the server's path check accepts them", () => {
    const path = imagePath(RID, 'imports', 'webp')
    expect(path).toMatch(new RegExp(`^${RID}/imports/[0-9a-f-]{36}\\.webp$`))
    expect(ownImportPaths(RID, [path])).toEqual([path])
  })

  it('uploadImportImage puts the photo into the named bucket under imports/', async () => {
    const { supabase, uploaded } = client()
    const result = await uploadImportImage(supabase, 'menu-imports', RID, PNG)
    expect(result.ok).toBe(true)
    expect(uploaded).toHaveLength(1)
    expect(uploaded[0].bucket).toBe('menu-imports')
    expect(uploaded[0].contentType).toBe('image/png')
    expect(result).toEqual({ ok: true, path: uploaded[0].path })
    expect(ownImportPaths(RID, [uploaded[0].path])).toEqual([uploaded[0].path])
  })

  it("uploadImportImage marks the bucket policy's refusal and stops at the rate limit", async () => {
    const rls = client({ uploadError: { message: 'new row violates row-level security policy', status: 400 } })
    expect(await uploadImportImage(rls.supabase, 'menu-imports', RID, PNG)).toMatchObject({ ok: false, refused: true })
    const forbidden = client({ uploadError: { message: 'Unauthorized', status: 403 } })
    expect(await uploadImportImage(forbidden.supabase, 'menu-imports', RID, PNG)).toMatchObject({ refused: true })
    const other = client({ uploadError: { message: 'Internal error', status: 500 } })
    expect(await uploadImportImage(other.supabase, 'menu-imports', RID, PNG)).toEqual({
      ok: false,
      message: 'Internal error',
    })
    const limited = client({ slot: false })
    expect(await uploadImportImage(limited.supabase, 'menu-imports', RID, PNG)).toMatchObject({ rateLimited: true })
    expect(limited.uploaded).toEqual([])
  })

  it('removeImages removes all the photos of one bucket in one call and skips an empty list', async () => {
    const { supabase, removed } = client()
    await removeImages(supabase, 'menu-imports', [])
    await removeImages(supabase, 'menu-imports', [`${RID}/imports/a.png`, `${RID}/imports/b.png`])
    expect(removed).toEqual([{ bucket: 'menu-imports', paths: [`${RID}/imports/a.png`, `${RID}/imports/b.png`] }])
  })

  it('removeImages only logs a failure', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { supabase } = client({ removeError: { message: 'boom' } })
    await expect(removeImages(supabase, 'menu-imports', [`${RID}/imports/a.png`])).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalledWith('remove images failed', 1, 'boom')
    logged.mockRestore()
  })
})
