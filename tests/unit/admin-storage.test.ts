import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { removeStorageObjects } from '@/lib/admin/storage'

function client(failOnCall?: number) {
  const calls: string[][] = []
  const admin = {
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          calls.push(paths)
          return calls.length === failOnCall ? { data: null, error: { message: 'boom' } } : { data: [], error: null }
        },
      }),
    },
  }
  return { admin: admin as unknown as Parameters<typeof removeStorageObjects>[0], calls }
}

describe('removeStorageObjects', () => {
  it('removes in batches of 100', async () => {
    const { admin, calls } = client()
    const paths = Array.from({ length: 250 }, (_, i) => `r/items/${i}.png`)
    expect(await removeStorageObjects(admin, paths)).toEqual({ ok: true, removed: 250 })
    expect(calls.map((batch) => batch.length)).toEqual([100, 100, 50])
  })

  it('stops at the first failure and says how many went', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { admin } = client(2)
    const paths = Array.from({ length: 250 }, (_, i) => `r/items/${i}.png`)
    expect(await removeStorageObjects(admin, paths)).toEqual({ ok: false, removed: 100 })
  })
})
