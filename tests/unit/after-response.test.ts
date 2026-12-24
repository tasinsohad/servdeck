import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ after: [] as (() => unknown)[] }))
vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: (task: () => unknown) => state.after.push(task) }))

import { runAfterResponse, WAIT_LIMIT_MS } from '@/lib/after-response'

beforeEach(() => {
  state.after = []
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('runAfterResponse', () => {
  it('leaves the work for after the response', async () => {
    const task = vi.fn(async () => {})
    await runAfterResponse(task)
    expect(task).not.toHaveBeenCalled()
    expect(state.after).toEqual([task])
  })

  it('finishes the work before the response on Amplify', async () => {
    vi.stubEnv('AMPLIFY_APP_NAME', 'servdeck')
    let done = false
    await runAfterResponse(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      done = true
    })
    expect(done).toBe(true)
    expect(state.after).toEqual([])
  })

  it('does not hold a guest up for a push service that hangs, or fail with it', async () => {
    vi.stubEnv('AMPLIFY_APP_NAME', 'servdeck')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers()
    const hanging = runAfterResponse(() => new Promise(() => {}))
    await vi.advanceTimersByTimeAsync(WAIT_LIMIT_MS)
    await expect(hanging).resolves.toBeUndefined()
    await expect(runAfterResponse(async () => Promise.reject(new Error('down')))).resolves.toBeUndefined()
  })
})
