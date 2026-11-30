import { describe, expect, it } from 'vitest'
import { parseDevice } from '@/lib/activity/device'
import {
  isTrackableElement,
  pageNameFromPath,
  sanitizeLabel,
  sanitizePath,
  tapEventFromTarget,
  UsageBatcher,
} from '@/lib/activity/tracker'

describe('parseDevice', () => {
  it('detects mobile Android Chrome without storing raw user agent', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
    expect(parseDevice(ua)).toBe('Phone · Android (Chrome)')
  })

  it('detects iPhone Safari and iPad Safari', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
    const ipad =
      'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
    expect(parseDevice(iphone)).toBe('Phone · iPhone (Safari)')
    expect(parseDevice(ipad)).toBe('Tablet · iPad (Safari)')
  })

  it('detects desktop browsers and returns Unknown for empty UA', () => {
    const macChrome =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    expect(parseDevice(macChrome)).toBe('Computer · Mac (Chrome)')
    expect(parseDevice('')).toBe('Unknown')
    expect(parseDevice(null)).toBe('Unknown')
  })
})

describe('sanitizeLabel & sanitizePath', () => {
  it('strips whitespace, emails, and BD mobile numbers and limits length to 60 chars', () => {
    expect(sanitizeLabel('  Call   01711223344   or  test@example.com  ')).toBe(
      'Call [phone] or [email]',
    )
    expect(sanitizeLabel('A'.repeat(100)).length).toBe(60)
  })

  it('normalizes dynamic guest tokens out of paths', () => {
    expect(sanitizePath('/t/secret-qr-token/table?foo=bar')).toBe('/t/[qr]')
    expect(sanitizePath('/p/counter-123#top')).toBe('/p/[code]')
    expect(sanitizePath('/app/live?tab=1')).toBe('/app/live')
  })

  it('maps guest and staff routes to readable screen names', () => {
    expect(pageNameFromPath('/t/abc', 'guest')).toBe('Menu')
    expect(pageNameFromPath('/app/live', 'staff')).toBe('Live')
    expect(pageNameFromPath('/app/tables/qr', 'staff')).toBe('QR Designer')
  })
})

describe('isTrackableElement & tapEventFromTarget', () => {
  it('ignores inputs, textareas, selects, and data-no-track elements', () => {
    const fakeEl = (tag: string, attrs: Record<string, string> = {}, blockSelector = '') => {
      const el = {
        tagName: tag.toUpperCase(),
        getAttribute: (k: string) => attrs[k] ?? null,
        textContent: attrs.text ?? '',
        closest: (selector: string): Element | null => {
          if (blockSelector && selector.includes(blockSelector)) return el as unknown as Element
          if (!blockSelector && selector.includes(tag)) return el as unknown as Element
          return null
        },
      }
      return el as unknown as Element
    }

    expect(isTrackableElement(fakeEl('input', {}, 'input'))).toBeNull()
    expect(isTrackableElement(fakeEl('textarea', {}, 'textarea'))).toBeNull()
    expect(isTrackableElement(fakeEl('button', {}, '[data-no-track]'))).toBeNull()

    const btn = fakeEl('button', { 'data-track': 'live.take_payment', text: 'Pay ৳500' })
    expect(tapEventFromTarget(btn, '/app/live')).toEqual({
      kind: 'tap',
      name: 'live.take_payment',
      path: '/app/live',
    })
  })
})

describe('UsageBatcher', () => {
  it('queues events, flushes automatically at 30 items, and sends beacons on flush(true)', () => {
    const sent: Array<{ body: string; beacon: boolean }> = []
    const batcher = new UsageBatcher((body, beacon) => sent.push({ body, beacon }))
    batcher.setContext({ restaurantId: 'r-1', actor: 'guest', visitId: 'v-1' })

    for (let i = 0; i < 29; i++) {
      batcher.push({ kind: 'tap', name: `btn-${i}`, path: '/t/abc' })
    }
    expect(batcher.pendingCount()).toBe(29)
    expect(sent).toHaveLength(0)

    // 30th event triggers automatic batch flush
    batcher.push({ kind: 'tap', name: 'btn-29', path: '/t/abc' })
    expect(batcher.pendingCount()).toBe(0)
    expect(sent).toHaveLength(1)
    expect(JSON.parse(sent[0].body).events).toHaveLength(30)
    expect(sent[0].beacon).toBe(false)

    batcher.push({ kind: 'page_view', name: 'Menu', path: '/t/abc' })
    batcher.flush(true)
    expect(sent).toHaveLength(2)
    expect(sent[1].beacon).toBe(true)
  })
})
