import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MenuReader } from '@/lib/ai/types'

const ID = '1c1c1c1c-0000-4000-8000-000000000001'
const OTHER_ID = '1c1c1c1c-0000-4000-8000-000000000002'
const state = vi.hoisted(() => ({ after: [] as (() => unknown)[], runs: [] as unknown[][] }))

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: (task: () => unknown) => state.after.push(task) }))
vi.mock('@/lib/ai/run-import', () => ({
  runMenuImport: async (...args: unknown[]) => {
    state.runs.push(args)
  },
}))

import { POST } from '@/app/api/menu-import/read/route'
import { startImportReader } from '@/lib/ai/start-import'

const fetchMock = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>()

beforeEach(() => {
  Object.assign(state, { after: [], runs: [] })
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('SUPABASE_SECRET_KEY', 'test-secret')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://servdeck.example.com')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('startImportReader', () => {
  it('reads after the response when not on Amplify', async () => {
    await startImportReader(ID)
    expect(state.runs).toEqual([])
    await state.after[0]()
    expect(state.runs).toEqual([[ID]])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  describe('on Amplify', () => {
    beforeEach(() => vi.stubEnv('AMPLIFY_APP_NAME', 'servdeck'))

    it('sends the site a request that reads that import, and hangs up without an error', async () => {
      fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'))
      await startImportReader(ID)
      expect(state.after).toEqual([])
      expect(state.runs).toEqual([])
      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe('https://servdeck.example.com/api/menu-import/read')
      const response = await POST(new Request(url, { ...init, signal: null }))
      expect(response.status).toBe(204)
      expect(state.runs).toEqual([[ID]])
    })

    it('has nothing left to do when reading ended within the wait', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
      await startImportReader(ID)
      expect(state.runs).toEqual([])
    })

    it('stores "busy" when the request is refused or fails, so the manager is not left waiting', async () => {
      for (const answer of [Promise.resolve(new Response(null, { status: 403 })), Promise.reject(new TypeError('x'))]) {
        state.runs = []
        fetchMock.mockReturnValueOnce(answer)
        await startImportReader(ID)
        const [id, reader] = state.runs[0] as [string, MenuReader]
        expect(id).toBe(ID)
        expect(await reader.read([])).toEqual({ ok: false, error: 'busy', usage: null })
      }
    })
  })
})

describe('the reading request', () => {
  const post = (body: string, authorization?: string) =>
    POST(
      new Request('https://servdeck.example.com/api/menu-import/read', {
        method: 'POST',
        body,
        headers: authorization ? { authorization } : {},
      }),
    )

  it('refuses anyone without the token for that import', async () => {
    vi.stubEnv('AMPLIFY_APP_NAME', 'servdeck')
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await startImportReader(OTHER_ID)
    const otherToken = new Headers(fetchMock.mock.calls[0][1].headers).get('authorization')!
    const body = JSON.stringify({ importId: ID })
    for (const answer of [
      await post(body),
      await post(body, 'Bearer nope'),
      await post(body, otherToken),
      await post('not json', otherToken),
      await post(JSON.stringify({ importId: 'nope' }), otherToken),
    ]) {
      expect(answer.status).toBe(401)
    }
    expect(state.runs).toEqual([])
  })

  it('refuses everyone when the server has no key', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', '')
    expect((await post(JSON.stringify({ importId: ID }), 'Bearer null')).status).toBe(401)
    expect(state.runs).toEqual([])
  })
})
