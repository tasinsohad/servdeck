import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MenuReader } from '@/lib/ai/types'

const ID = '1c1c1c1c-0000-4000-8000-000000000001'
const state = vi.hoisted(() => ({
  after: [] as (() => unknown)[],
  runs: [] as unknown[][],
  sent: [] as { FunctionName: string; InvocationType: string; Payload: Uint8Array }[],
  sendError: null as Error | null,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: (task: () => unknown) => state.after.push(task) }))
vi.mock('@/lib/ai/run-import', () => ({
  runMenuImport: async (...args: unknown[]) => {
    state.runs.push(args)
  },
}))
vi.mock('@aws-sdk/client-lambda', () => ({
  InvokeCommand: class {
    constructor(public input: (typeof state.sent)[number]) {}
  },
  LambdaClient: class {
    async send(command: { input: (typeof state.sent)[number] }) {
      if (state.sendError) throw state.sendError
      state.sent.push(command.input)
    }
  },
}))

import { canReadMenus } from '@/lib/ai/menu-reader-function'
import { startImportReader } from '@/lib/ai/start-import'
import { handler } from '../../functions/menu-reader/handler'

beforeEach(() => {
  Object.assign(state, { after: [], runs: [], sent: [], sendError: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('startImportReader', () => {
  it('reads here after the response when there is no function', async () => {
    await startImportReader(ID)
    expect(state.runs).toEqual([])
    await state.after[0]()
    expect(state.runs).toEqual([[ID]])
  })

  it('hands the import to the function, which reads that import', async () => {
    vi.stubEnv('MENU_READER_FUNCTION', 'menu-reader')
    await startImportReader(ID)
    expect(state.after).toEqual([])
    expect(state.sent[0]).toMatchObject({ FunctionName: 'menu-reader', InvocationType: 'Event' })
    await handler(JSON.parse(new TextDecoder().decode(state.sent[0].Payload)))
    expect(state.runs).toEqual([[ID]])
  })

  it('stores "busy" when the function cannot be started, so the manager is not left waiting', async () => {
    vi.stubEnv('MENU_READER_FUNCTION', 'menu-reader')
    state.sendError = new Error('AccessDenied')
    await startImportReader(ID)
    const [id, reader] = state.runs[0] as [string, MenuReader]
    expect(id).toBe(ID)
    expect(await reader.read([])).toEqual({ ok: false, error: 'busy', usage: null })
  })
})

describe('the function', () => {
  it('ignores a call without a proper import id', async () => {
    await handler({ importId: 'nope' })
    await handler(null)
    expect(state.runs).toEqual([])
  })
})

describe('canReadMenus', () => {
  it('is false only on Amplify without the function', () => {
    expect(canReadMenus()).toBe(true)
    vi.stubEnv('AMPLIFY_APP_NAME', 'servdeck')
    expect(canReadMenus()).toBe(false)
    vi.stubEnv('MENU_READER_FUNCTION', 'menu-reader')
    expect(canReadMenus()).toBe(true)
  })
})
