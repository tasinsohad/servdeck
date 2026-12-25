import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepSession, RETRY_MS } from '@/lib/session-keeper'

const fetchMock = vi.fn<() => Promise<Response>>()
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
const answer = (renewIn: number | null) => Promise.resolve(Response.json({ renewIn }))
let stop: () => void

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock.mockReset().mockImplementation(() => answer(3300))
  page.visibilityState = 'visible'
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', new EventTarget())
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('keepSession', () => {
  it('renews when due and then keeps going', async () => {
    stop = keepSession(100)
    await vi.advanceTimersByTimeAsync(99_000)
    expect(fetchMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetchMock.mock.calls).toEqual([['/auth/renew', { method: 'POST' }]])
    await vi.advanceTimersByTimeAsync(3_300_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('renews at once when a page opens with an ended sign-in', async () => {
    stop = keepSession(0)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('renews when a phone wakes up late, but not when it is early or still hidden', async () => {
    stop = keepSession(1000)
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).not.toHaveBeenCalled()
    vi.setSystemTime(Date.now() + 5_000_000) // asleep: no timer ran
    page.visibilityState = 'hidden'
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).not.toHaveBeenCalled()
    page.visibilityState = 'visible'
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('tries again after a failure, one request at a time', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(new Response(null, { status: 500 }))
    stop = keepSession(0)
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('stops once signed out, or when the page is left', async () => {
    fetchMock.mockImplementation(() => answer(null))
    stop = keepSession(0)
    await vi.advanceTimersByTimeAsync(10_000_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    stop()
    fetchMock.mockClear()
    stop = keepSession(10)
    stop()
    await vi.advanceTimersByTimeAsync(10_000_000)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
