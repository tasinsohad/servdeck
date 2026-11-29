import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TimeoutError, withTimeout } from '@/lib/print/timeout'

describe('withTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('settles with the work when it finishes in time, and never hangs up', async () => {
    const onTimeout = vi.fn()
    const work = new Promise<string>((resolve) => setTimeout(() => resolve('sent'), 1000))
    const result = withTimeout(work, 25_000, onTimeout)
    await vi.advanceTimersByTimeAsync(1000)
    await expect(result).resolves.toBe('sent')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(onTimeout).not.toHaveBeenCalled()
  })

  it('passes the work’s own failure through', async () => {
    const onTimeout = vi.fn()
    const result = withTimeout(Promise.reject(new Error('GATT error')), 25_000, onTimeout)
    await expect(result).rejects.toThrow('GATT error')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(onTimeout).not.toHaveBeenCalled()
  })

  it('hangs up and rejects with a TimeoutError when the work takes too long', async () => {
    const onTimeout = vi.fn()
    const result = withTimeout(new Promise<void>(() => {}), 25_000, onTimeout)
    const settled = expect(result).rejects.toBeInstanceOf(TimeoutError)
    await vi.advanceTimersByTimeAsync(24_999)
    expect(onTimeout).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await settled
    expect(onTimeout).toHaveBeenCalledTimes(1)
  })

  it('ignores the work failing after the timeout (no unhandled rejection)', async () => {
    let fail: (error: Error) => void = () => {}
    const work = new Promise<void>((_, reject) => {
      fail = reject
    })
    const result = withTimeout(work, 100)
    const settled = expect(result).rejects.toThrow('Timed out after 100 ms')
    await vi.advanceTimersByTimeAsync(100)
    await settled
    fail(new Error('disconnected'))
    await vi.advanceTimersByTimeAsync(0)
  })

  it('still reports the timeout when hanging up throws', async () => {
    const result = withTimeout(new Promise<void>(() => {}), 100, () => {
      throw new Error('already disconnected')
    })
    const settled = expect(result).rejects.toBeInstanceOf(TimeoutError)
    await vi.advanceTimersByTimeAsync(100)
    await settled
  })
})
