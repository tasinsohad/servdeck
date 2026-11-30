import { describe, it, expect, vi, beforeEach } from 'vitest'

type DbError = { code?: string; message: string }

const state = vi.hoisted(() => ({
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as DbError | null,
  table: null as { label: string; qr_code: string } | null,
  counterCode: null as string | null,
  revalidated: [] as string[],
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: () => {},
}))
vi.mock('@/lib/auth/staff', () => ({
  requireStaff: async () => ({ staffId: 's1', restaurantId: '0b0b0b0b-0000-4000-8000-000000000001', role: 'manager', lang: 'en' }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.rpcError }
    },
    // tables.select(...).eq(...).eq(...).maybeSingle() for loadCardFile (Task 7)
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: state.table, error: null }),
      }
      return query
    },
  }),
}))
// Used by loadCardFile (Task 7).
vi.mock('@/lib/site-server', () => ({ requestSiteUrl: async () => 'https://servdeck.app' }))
vi.mock('@/lib/qr/settings-server', async () => {
  const { DEFAULT_QR_STYLE } = await import('@/lib/qr/style')
  return {
    loadQrSettings: async () => ({
      style: DEFAULT_QR_STYLE,
      brandingRemovable: false,
      logoPath: null,
      restaurantName: 'Dhaka Grill',
      counterCode: state.counterCode,
    }),
    logoDataUri: async () => null,
  }
})

import { resetQrStyle, saveQrStyle } from '@/app/app/tables/qr/actions'
import { loadCardFile, loadCounterCardFile } from '@/app/app/tables/card-actions'
import { DEFAULT_QR_STYLE, QR_STYLE_ERRORS } from '@/lib/qr/style'

function form(value: unknown): FormData {
  const data = new FormData()
  data.set('style', typeof value === 'string' ? value : JSON.stringify(value))
  return data
}

beforeEach(() => {
  state.rpc = []
  state.rpcError = null
  state.table = null
  state.counterCode = null
  state.revalidated = []
})

describe('saveQrStyle', () => {
  it('saves a valid design through save_qr_style', async () => {
    const style = { ...DEFAULT_QR_STYLE, dots: 'rounded', template: 'banner' }
    expect(await saveQrStyle({}, form(style))).toEqual({ message: 'QR design saved' })
    expect(state.rpc).toEqual([
      { fn: 'save_qr_style', args: { p_restaurant_id: '0b0b0b0b-0000-4000-8000-000000000001', p_style: style } },
    ])
    expect(state.revalidated).toEqual(['/app/tables'])
  })
  it('refuses a low-contrast design without calling the database', async () => {
    expect(await saveQrStyle({}, form({ ...DEFAULT_QR_STYLE, dotColor: '#cccccc' }))).toEqual({
      error: QR_STYLE_ERRORS.contrast,
    })
    expect(state.rpc).toEqual([])
  })
  it('refuses broken JSON', async () => {
    expect(await saveQrStyle({}, form('{nope'))).toEqual({ error: 'Invalid input' })
    expect(state.rpc).toEqual([])
  })
  it('explains the branding rule when the database refuses it', async () => {
    state.rpcError = { code: '42501', message: 'branding_locked' }
    expect(await saveQrStyle({}, form({ ...DEFAULT_QR_STYLE, hidePoweredBy: true }))).toEqual({
      error: QR_STYLE_ERRORS.branding,
    })
  })
  it('explains a design that is too large', async () => {
    state.rpcError = { code: '23514', message: 'new row violates check constraint' }
    expect(await saveQrStyle({}, form(DEFAULT_QR_STYLE))).toEqual({ error: 'This design is too large to save' })
  })
  it('hides other database errors behind the generic message', async () => {
    state.rpcError = { code: 'XX000', message: 'boom' }
    expect(await saveQrStyle({}, form(DEFAULT_QR_STYLE))).toEqual({ error: 'Something went wrong. Please try again.' })
  })
})

describe('resetQrStyle', () => {
  it('saves null (the Servdeck default)', async () => {
    expect(await resetQrStyle()).toEqual({ message: 'QR design reset to the Servdeck default' })
    expect(state.rpc[0]).toEqual({
      fn: 'save_qr_style',
      args: { p_restaurant_id: '0b0b0b0b-0000-4000-8000-000000000001', p_style: null },
    })
  })
})

describe('loadCardFile', () => {
  const TABLE = '7c0b2a52-6b1e-4c1a-9f3e-2b8c5d7e9a10'
  it('returns the table\'s card with the saved design and a safe file name', async () => {
    state.table = { label: 'Roof 2', qr_code: 'abc123' }
    const file = await loadCardFile(TABLE)
    expect(file.ok).toBe(true)
    if (!file.ok) return
    expect(file.fileName).toBe('qr-Roof-2')
    expect(file.svg).toContain('https://servdeck.app/t/abc123')
    expect(file.svg).toContain('Dhaka Grill')
    expect(file.svg).toContain('powered by Servdeck')
    expect(file.widthMm).toBe(90)
  })
  it('refuses an unknown or malformed table', async () => {
    expect(await loadCardFile('not-a-uuid')).toEqual({ ok: false, error: 'Table not found' })
    state.table = null
    expect(await loadCardFile(TABLE)).toEqual({ ok: false, error: 'Table not found' })
  })
})

describe('loadCounterCardFile', () => {
  it('returns the takeaway card with the same design', async () => {
    state.counterCode = 'c0dec0dec0dec0dec0dec0dec0dec0de'
    const file = await loadCounterCardFile()
    expect(file.ok).toBe(true)
    if (!file.ok) return
    expect(file.fileName).toBe('qr-Takeaway')
    expect(file.svg).toContain('https://servdeck.app/p/c0dec0dec0dec0dec0dec0dec0dec0de')
    expect(file.svg).toContain('>Takeaway<')
  })
  it('says so when the restaurant has no takeaway QR', async () => {
    expect(await loadCounterCardFile()).toEqual({ ok: false, error: 'Takeaway QR not found' })
  })
})
