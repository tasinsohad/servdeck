import { describe, it, expect } from 'vitest'
import { uploadImage } from '@/lib/storage'

function client(usage: { usedBytes: number; quotaMb: number }) {
  const uploads: string[] = []
  const supabase = {
    rpc: async () => ({ data: usage, error: null }),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          uploads.push(path)
          return { data: { path }, error: null }
        },
      }),
    },
  }
  return { supabase: supabase as unknown as Parameters<typeof uploadImage>[0], uploads }
}

const IMAGE = { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' as const, ext: 'png' as const }
const RID = '0b0b0b0b-0000-4000-8000-000000000001'

describe('uploadImage and the storage quota', () => {
  it('does not upload into a full folder and says how big the quota is', async () => {
    const { supabase, uploads } = client({ usedBytes: 100 * 1048576, quotaMb: 100 })
    expect(await uploadImage(supabase, RID, 'items', IMAGE)).toEqual({ ok: false, message: 'storage quota reached', quotaMb: 100 })
    expect(uploads).toEqual([])
  })

  it('uploads with a generated name while there is room', async () => {
    const { supabase, uploads } = client({ usedBytes: 1048576, quotaMb: 100 })
    const result = await uploadImage(supabase, RID, 'logo', IMAGE)
    expect(result.ok).toBe(true)
    expect(uploads[0]).toMatch(new RegExp(`^${RID}/logo/[0-9a-f-]{36}\\.png$`))
  })
})
