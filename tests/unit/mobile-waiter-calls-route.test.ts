import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetCurrentStaff = vi.fn()
const mockLoadActiveCalls = vi.fn()
const mockRpc = vi.fn()

vi.mock('@/lib/auth/staff', () => ({
  getCurrentStaff: () => mockGetCurrentStaff(),
}))

vi.mock('@/lib/help/load', () => ({
  loadActiveCalls: (...args: unknown[]) => mockLoadActiveCalls(...args),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    auth: { getSession: async () => ({ data: { session: { access_token: 'own-token' } } }) },
  }),
}))

import { GET, POST } from '@/app/api/mobile/waiter-calls/route'

describe('/api/mobile/waiter-calls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when unauthenticated', async () => {
    mockGetCurrentStaff.mockResolvedValue(null)
    const res = await GET()
    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('returns sorted open calls with localized labels for a signed-in waiter on shift', async () => {
    mockGetCurrentStaff.mockResolvedValue({
      staffId: 'st-1',
      name: 'Nadia',
      role: 'waiter',
      restaurantId: 'rest-1',
      restaurantStatus: 'active',
      mustChangePassword: false,
      onShift: true,
      lang: 'en',
    })
    mockLoadActiveCalls.mockResolvedValue([
      {
        id: '11111111-1111-4111-8111-111111111111',
        tableSessionId: 'ts-1',
        tableLabel: 'T3',
        type: 'water',
        status: 'open',
        createdAt: '2026-11-30T10:00:00Z',
        escalationCount: 0,
        lastEscalatedAt: null,
        claimedByName: null,
        claimedAt: null,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        tableSessionId: 'ts-2',
        tableLabel: 'T4',
        type: 'bill',
        status: 'claimed',
        createdAt: '2026-11-30T09:59:00Z',
        escalationCount: 0,
        lastEscalatedAt: null,
        claimedByName: 'Nadia',
        claimedAt: '2026-11-30T09:59:30Z',
      },
    ])

    const res = await GET()
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.monitor).toBe(true)
    expect(json.direct).toMatchObject({
      url: expect.stringMatching(/\/rest\/v1\/rpc\/get_active_help_calls$/),
      token: 'own-token',
      body: { p_restaurant_id: 'rest-1' },
    })
    expect(json.calls).toEqual([
      {
        id: '11111111-1111-4111-8111-111111111111',
        key: '11111111-1111-4111-8111-111111111111:0',
        tableLabel: 'T3',
        type: 'water',
        escalationCount: 0,
        title: 'Incoming call',
        label: 'Table T3: Wants water',
        pickUpLabel: 'Pick up',
        silenceLabel: 'Silence',
      },
    ])
  })

  it('returns no calls when the waiter is off shift or absent', async () => {
    mockGetCurrentStaff.mockResolvedValue({
      staffId: 'st-1',
      name: 'Nadia',
      role: 'waiter',
      restaurantId: 'rest-1',
      restaurantStatus: 'active',
      mustChangePassword: false,
      onShift: false,
      lang: 'en',
    })
    const res = await GET()
    expect(res.status).toBe(200)
    await expect(res.json()).resolves.toEqual({ calls: [], monitor: true, onShift: false })
    expect(mockLoadActiveCalls).not.toHaveBeenCalled()
  })

  it('claims an incoming call on POST', async () => {
    mockGetCurrentStaff.mockResolvedValue({
      staffId: 'st-1',
      name: 'Nadia',
      role: 'waiter',
      restaurantId: 'rest-1',
      restaurantStatus: 'active',
      mustChangePassword: false,
      onShift: true,
      lang: 'en',
    })
    mockRpc.mockResolvedValue({ error: null })

    const callId = '11111111-1111-4111-8111-111111111111'
    const res = await POST(
      new Request('http://localhost:3000/api/mobile/waiter-calls', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'claim', callId }),
      }),
    )
    expect(res.status).toBe(200)
    expect(mockRpc).toHaveBeenCalledWith('claim_help_call', { p_call_id: callId })
  })
})
