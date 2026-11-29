import 'server-only'
import { promises as dns } from 'node:dns'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Agent, fetch as undiciFetch } from 'undici'

// Server-side request forgery guard for admin-configured AI base URLs (Addendum B #8): https only, no redirects
// followed, and in production the host must resolve only to public addresses (no loopback, private, link-local incl.
// 169.254.169.254, CGNAT, unique-local IPv6 or cloud metadata). Against DNS rebinding (a host that answers with a
// public address for the check and a private one for the request), production requests go through an undici Agent
// whose connect-time lookup runs the same check on the very addresses the socket connects to (pinnedFetch).

/** Thrown by guardedFetch; the adapters turn it into `unavailable` / `unreachable`, never into text for a person. */
export class BlockedUrlError extends Error {
  constructor(readonly reason: 'not_https' | 'invalid' | 'private_host' | 'unresolvable' | 'redirect') {
    super(`AI base URL refused: ${reason}`)
    this.name = 'BlockedUrlError'
  }
}

const blockedV4 = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT (incl. 100.100.100.200, a cloud metadata address)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (incl. 169.254.169.254 metadata)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
] as const) {
  blockedV4.addSubnet(network, prefix, 'ipv4')
}

const blockedV6 = new BlockList()
for (const [network, prefix] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['100::', 64], // discard
  ['2001:db8::', 32], // documentation
  ['fc00::', 7], // unique local (incl. fd00:ec2::254 metadata)
  ['fe80::', 10], // link-local
  ['fec0::', 10], // old site-local
  ['ff00::', 8], // multicast
] as const) {
  blockedV6.addSubnet(network, prefix, 'ipv6')
}

const BLOCKED_HOST_NAMES = new Set(['localhost', 'metadata', 'metadata.google.internal', 'instance-data'])
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.home.arpa']

/** An IPv6 address as eight 16-bit numbers, or null when it is not one. */
function ipv6Groups(address: string): number[] | null {
  let text = address.toLowerCase()
  const zone = text.indexOf('%')
  if (zone >= 0) text = text.slice(0, zone)
  // A dotted IPv4 tail (::ffff:1.2.3.4) becomes two groups.
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) {
    if (isIP(dotted[2]) !== 4) return null
    const [a, b, c, d] = dotted[2].split('.').map(Number)
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const parse = (part: string) => (part ? part.split(':') : [])
  const head = parse(halves[0])
  const tail = halves.length === 2 ? parse(halves[1]) : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null
  return groups.map((group) => parseInt(group, 16))
}

function v4FromGroups(high: number, low: number): string {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.')
}

/** True for any address an AI request must never reach (see the ranges above). Unparseable input counts as blocked. */
export function isBlockedAddress(address: string): boolean {
  const version = isIP(address.replace(/%.*$/, ''))
  if (version === 4) return blockedV4.check(address, 'ipv4')
  if (version !== 6) return true
  const groups = ipv6Groups(address)
  if (!groups) return true
  const zeros = (from: number, to: number) => groups.slice(from, to).every((group) => group === 0)
  // IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d), NAT64 (64:ff9b::a.b.c.d): check the IPv4 inside.
  if (zeros(0, 5) && (groups[5] === 0xffff || groups[5] === 0)) {
    if (groups[5] === 0 && zeros(5, 8)) return true // ::
    if (groups[5] === 0 && groups[6] === 0) return blockedV6.check(address, 'ipv6') // ::1 and friends
    return isBlockedAddress(v4FromGroups(groups[6], groups[7]))
  }
  if (groups[0] === 0x64 && groups[1] === 0xff9b && zeros(2, 6)) return isBlockedAddress(v4FromGroups(groups[6], groups[7]))
  // 6to4 (2002:a.b.c.d::/48) carries an IPv4 address in groups 1–2.
  if (groups[0] === 0x2002) return isBlockedAddress(v4FromGroups(groups[1], groups[2]))
  return blockedV6.check(address, 'ipv6')
}

/** Host names that point inside the machine or the cloud network without needing DNS. */
export function isBlockedHostName(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  if (!host || !host.includes('.')) return true // single-label names resolve through local search domains
  if (BLOCKED_HOST_NAMES.has(host)) return true
  return BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
}

export type LookupAll = (hostname: string) => Promise<Array<{ address: string; family: number }>>

const systemLookup: LookupAll = (hostname) => dns.lookup(hostname, { all: true, verbatim: true })

export type GuardOptions = {
  /** Production refuses private hosts; development allows them (https and no redirects still apply). */
  production?: boolean
  lookup?: LookupAll
}

function isProduction(options: GuardOptions): boolean {
  return options.production ?? process.env.NODE_ENV === 'production'
}

/**
 * Throws BlockedUrlError unless the URL may be called: https, and in production a public host whose every DNS
 * answer is a public address.
 */
export async function assertSafeUrl(input: string | URL, options: GuardOptions = {}): Promise<void> {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new BlockedUrlError('invalid')
  }
  if (url.protocol !== 'https:') throw new BlockedUrlError('not_https')
  if (url.username || url.password) throw new BlockedUrlError('invalid')
  if (!isProduction(options)) return
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) {
    if (isBlockedAddress(host)) throw new BlockedUrlError('private_host')
    return
  }
  if (isBlockedHostName(host)) throw new BlockedUrlError('private_host')
  let answers: Array<{ address: string }>
  try {
    answers = await (options.lookup ?? systemLookup)(host)
  } catch {
    throw new BlockedUrlError('unresolvable')
  }
  if (answers.length === 0) throw new BlockedUrlError('unresolvable')
  if (answers.some((answer) => isBlockedAddress(answer.address))) throw new BlockedUrlError('private_host')
}

/** The same check as a result, for the admin settings form: why a base URL cannot be saved, or null. */
export async function baseUrlProblem(
  url: string,
  options: GuardOptions = {},
): Promise<BlockedUrlError['reason'] | null> {
  try {
    await assertSafeUrl(url, options)
    return null
  } catch (error) {
    if (error instanceof BlockedUrlError) return error.reason
    throw error
  }
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

/**
 * fetch with the guard before every request and redirects never followed: a 3xx answer throws BlockedUrlError
 * instead of being returned or followed. In production the request itself goes through pinnedFetch, so a host that
 * changes its DNS answer after the check still cannot reach a private address. `fetchImpl`: a stand-in for tests.
 */
export function guardedFetch(fetchImpl?: FetchLike, options: GuardOptions = {}): FetchLike {
  return async (input, init) => {
    const send = fetchImpl ?? defaultFetch(options)
    const url = input instanceof Request ? input.url : input
    await assertSafeUrl(url, options)
    const response = await send(input, { ...init, redirect: 'manual' })
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      throw new BlockedUrlError('redirect')
    }
    return response
  }
}

/**
 * True when an error, or one of its causes (fetch wraps a connect error as TypeError('fetch failed', { cause }), and
 * the Anthropic SDK wraps that again), is the guard refusing a URL.
 */
export function isBlockedUrlError(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current instanceof BlockedUrlError) return true
    current = current.cause
  }
  return false
}

export type PinOptions = {
  lookup?: LookupAll
  /** A stand-in for tests (e.g. to let a local test server through); the app uses isBlockedAddress. */
  isBlocked?: (address: string) => boolean
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | Array<{ address: string; family: number }>, family?: number) => void

/**
 * A net/tls `lookup` for connect time: resolves the host and refuses it (BlockedUrlError) when any answer is a blocked
 * address, so the socket only ever connects to an address that passed the check.
 */
export function pinnedLookup(options: PinOptions = {}): LookupFunction {
  const resolve = options.lookup ?? systemLookup
  const blocked = options.isBlocked ?? isBlockedAddress
  const lookup = (hostname: string, lookupOptions: unknown, maybeCallback?: unknown) => {
    const callback = (typeof lookupOptions === 'function' ? lookupOptions : maybeCallback) as LookupCallback
    const all = typeof lookupOptions === 'object' && lookupOptions !== null && 'all' in lookupOptions && Boolean(lookupOptions.all)
    const host = hostname.replace(/^\[|\]$/g, '')
    // (Host names like localhost were refused before the request by assertSafeUrl; here only addresses matter.)
    const answers: Promise<Array<{ address: string; family: number }>> = isIP(host)
      ? Promise.resolve([{ address: host, family: isIP(host) }])
      : resolve(host)
    answers
      .then(
        (list) => {
          if (list.length === 0) return new BlockedUrlError('unresolvable')
          if (list.some((answer) => blocked(answer.address))) return new BlockedUrlError('private_host')
          return list
        },
        (error: unknown) => (error instanceof BlockedUrlError ? error : new BlockedUrlError('unresolvable')),
      )
      .then((outcome) => {
        if (outcome instanceof BlockedUrlError) callback(outcome, '')
        else if (all) callback(null, outcome)
        else callback(null, outcome[0].address, outcome[0].family)
      })
  }
  return lookup as unknown as LookupFunction
}

/**
 * fetch through an undici Agent that checks every address at connect time (pinnedLookup). Takes a URL string or URL
 * (the adapters and the Anthropic SDK pass one) and returns a standard Response.
 */
export function pinnedFetch(options: PinOptions = {}): FetchLike {
  const dispatcher = new Agent({ connect: { lookup: pinnedLookup(options) } })
  return (input, init) => {
    const url = input instanceof Request ? input.url : input
    return undiciFetch(url, { ...(init as Parameters<typeof undiciFetch>[1]), dispatcher }) as unknown as Promise<Response>
  }
}

let productionFetch: FetchLike | null = null

/** The fetch guardedFetch uses by default: pinned in production, the global fetch elsewhere. */
function defaultFetch(options: GuardOptions): FetchLike {
  if (!isProduction(options)) return globalThis.fetch
  productionFetch ??= pinnedFetch({ lookup: options.lookup })
  return productionFetch
}
