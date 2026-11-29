import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

vi.mock('server-only', () => ({}))

import { createAnthropicClient } from '@/lib/ai/menu-extract'
import {
  BlockedUrlError,
  guardedFetch,
  isBlockedUrlError,
  pinnedFetch,
  pinnedLookup,
  type LookupAll,
} from '@/lib/ai/providers/ssrf'

// The connect-time DNS check (DNS rebinding). Only a local test server is ever reached: the stand-in lookups map
// made-up host names to 127.0.0.1, and no request leaves the machine.

const answer = (address: string, family = 4): LookupAll => async () => [{ address, family }]

function lookupOnce(lookup: ReturnType<typeof pinnedLookup>, host: string, options: object) {
  return new Promise<{ error: unknown; address: unknown; family: unknown }>((resolve) => {
    ;(lookup as unknown as (h: string, o: object, cb: (...args: unknown[]) => void) => void)(host, options, (error, address, family) =>
      resolve({ error, address, family }),
    )
  })
}

let server: Server
let port: number

beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader('content-type', 'application/json')
    if (request.url?.startsWith('/v1/messages')) {
      response.end(
        JSON.stringify({
          id: 'msg_local',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-5',
          content: [{ type: 'text', text: 'OK' }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 3, output_tokens: 1 },
        }),
      )
      return
    }
    response.end(JSON.stringify({ path: request.url }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

describe('pinnedLookup', () => {
  it('hands back the checked address, one or all', async () => {
    const lookup = pinnedLookup({ lookup: answer('93.184.216.34') })
    expect(await lookupOnce(lookup, 'api.example.com', {})).toEqual({ error: null, address: '93.184.216.34', family: 4 })
    expect(await lookupOnce(lookup, 'api.example.com', { all: true })).toEqual({
      error: null,
      address: [{ address: '93.184.216.34', family: 4 }],
      family: undefined,
    })
  })

  it.each([
    ['a private address', answer('10.0.0.5'), 'private_host'],
    ['the cloud metadata address', answer('169.254.169.254'), 'private_host'],
    ['an IPv4-mapped loopback', answer('::ffff:127.0.0.1', 6), 'private_host'],
    ['no answer', (async () => []) as LookupAll, 'unresolvable'],
    ['a failed lookup', (async () => Promise.reject(new Error('ENOTFOUND'))) as LookupAll, 'unresolvable'],
  ])('refuses %s at connect time', async (_case, lookup, reason) => {
    const { error } = await lookupOnce(pinnedLookup({ lookup }), 'api.example.com', { all: true })
    expect(error).toBeInstanceOf(BlockedUrlError)
    expect((error as BlockedUrlError).reason).toBe(reason)
  })

  it('refuses when any one of several answers is private', async () => {
    const lookup: LookupAll = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '192.168.1.10', family: 4 },
    ]
    expect((await lookupOnce(pinnedLookup({ lookup }), 'api.example.com', {})).error).toBeInstanceOf(BlockedUrlError)
  })
})

describe('pinnedFetch', () => {
  it('connects to the address its lookup checked', async () => {
    const fetcher = pinnedFetch({ lookup: answer('127.0.0.1'), isBlocked: () => false })
    const response = await fetcher(`http://reader.example:${port}/v1/ping`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ path: '/v1/ping' })
  })

  it('never connects to a blocked address, and the error says why', async () => {
    const fetcher = pinnedFetch({ lookup: answer('127.0.0.1') })
    const failure = await fetcher(`http://reader.example:${port}/v1/ping`).catch((error: unknown) => error)
    expect(isBlockedUrlError(failure)).toBe(true)
  })

  it('stops DNS rebinding: a host that answers public for the check and private for the request is refused', async () => {
    let calls = 0
    const rebinding: LookupAll = async () => [{ address: calls++ === 0 ? '93.184.216.34' : '127.0.0.1', family: 4 }]
    const fetcher = guardedFetch(pinnedFetch({ lookup: rebinding }), { production: true, lookup: rebinding })
    const failure = await fetcher(`https://rebind.example:${port}/v1/ping`).catch((error: unknown) => error)
    expect(calls).toBe(2)
    expect(isBlockedUrlError(failure)).toBe(true)
  })

  it('works as the Anthropic SDK fetch, and its refusals stay recognisable through the SDK wrapping', async () => {
    const client = createAnthropicClient({
      apiKey: 'test-key-not-real',
      baseUrl: `http://reader.example:${port}`,
      fetch: pinnedFetch({ lookup: answer('127.0.0.1'), isBlocked: () => false }),
    })
    const message = await client.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16,
      messages: [{ role: 'user', content: 'Reply with the word OK.' }],
    })
    expect(message.content).toEqual([{ type: 'text', text: 'OK' }])

    const blocked = createAnthropicClient({
      apiKey: 'test-key-not-real',
      baseUrl: `http://reader.example:${port}`,
      fetch: pinnedFetch({ lookup: answer('127.0.0.1') }),
    })
    const failure = await blocked.messages
      .create({ model: 'claude-opus-5-5', max_tokens: 16, messages: [{ role: 'user', content: 'Hi' }] })
      .catch((error: unknown) => error)
    expect(isBlockedUrlError(failure)).toBe(true)
  })
})
