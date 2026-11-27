import { describe, it, expect } from 'vitest'
import { baseUrlForRequest, tableUrl } from '@/lib/site'

describe('tableUrl', () => {
  it('builds a table url and trims trailing slashes', () => {
    expect(tableUrl('abc', 'https://servdeck.app/')).toBe('https://servdeck.app/t/abc')
  })
})

describe('baseUrlForRequest', () => {
  const site = 'https://servdeck.app'

  it('always uses the configured site in production', () => {
    expect(baseUrlForRequest('192.168.0.230:3000', 'http', { isProduction: true, siteUrl: site })).toBe(site)
  })

  it('uses the address the manager opened in development, so a phone on the same Wi-Fi can scan it', () => {
    expect(baseUrlForRequest('192.168.0.230:3000', null, { isProduction: false, siteUrl: site })).toBe(
      'http://192.168.0.230:3000',
    )
    expect(baseUrlForRequest('localhost:3000', 'http', { isProduction: false, siteUrl: site })).toBe(
      'http://localhost:3000',
    )
  })

  it('keeps https from a tunnel in development', () => {
    expect(baseUrlForRequest('abc.trycloudflare.com', 'https', { isProduction: false, siteUrl: site })).toBe(
      'https://abc.trycloudflare.com',
    )
  })

  it('falls back to the configured site when the host is missing or not a plain host', () => {
    expect(baseUrlForRequest(null, 'http', { isProduction: false, siteUrl: site })).toBe(site)
    expect(baseUrlForRequest('evil.com/<script>', 'http', { isProduction: false, siteUrl: site })).toBe(site)
    expect(baseUrlForRequest('a b', 'http', { isProduction: false, siteUrl: site })).toBe(site)
  })
})
