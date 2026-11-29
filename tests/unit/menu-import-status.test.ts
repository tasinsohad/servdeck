import { describe, it, expect } from 'vitest'
import {
  IMPORT_STATUSES,
  addedMessage,
  dishCountText,
  fixLinesMessage,
  flagsMessage,
  importErrorMessage,
  importQuotaSchema,
  importRpcError,
  isWorking,
  ownImportPaths,
  readyMessage,
  statusChip,
  type ImportStatus,
} from '@/lib/menu-import/status'

const RID = '0b0b0b0b-0000-4000-8000-000000000001'

describe('import messages', () => {
  it('words each failure for the manager and falls back for anything unknown', () => {
    expect(importErrorMessage('busy')).toBe(
      'The menu reader is busy right now. Try again in a few minutes. This try does not count toward your monthly imports.',
    )
    expect(importErrorMessage('not_a_menu')).toBe(
      "These photos don't look like a menu. Try a clearer photo of the printed menu.",
    )
    expect(importErrorMessage('too_long')).toBe('This menu is too long to read in one go. Import fewer photos at a time.')
    expect(importErrorMessage('constructor')).toBe(importErrorMessage('failed'))
    expect(importErrorMessage(null)).toBe(importErrorMessage('failed'))
  })

  it('maps the import RPC refusals, plan limits and role checks', () => {
    expect(importRpcError({ code: 'P0001', message: 'import_in_progress' })).toBe(
      'A menu import is already running. Wait for it to finish.',
    )
    expect(importRpcError({ code: 'P0001', message: 'import_already_applied' })).toBe(
      'These dishes were already added to your menu.',
    )
    expect(importRpcError({ code: 'P0001', message: 'limit_ai_imports', details: '5' })).toBe(
      "Your plan allows 5 AI menu imports a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.",
    )
    expect(importRpcError({ code: 'P0001', message: 'limit_dishes', details: '200' })).toBe(
      'Your plan allows 200 dishes. Delete dishes you no longer serve, or contact Servdeck support for more.',
    )
    expect(importRpcError({ code: '42501', message: 'not_allowed' })).toBe("Your role can't do that.")
    expect(importRpcError({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBeNull()
  })

  it('counts flagged prices, lines to fix and dishes in plain words', () => {
    expect(flagsMessage(1)).toBe('1 price needs checking')
    expect(flagsMessage(2)).toBe('2 prices need checking')
    expect(fixLinesMessage(1)).toBe('Fix 1 line before adding the dishes to your menu.')
    expect(fixLinesMessage(3)).toBe('Fix 3 lines before adding the dishes to your menu.')
    expect(dishCountText(4, 2)).toBe('4 dishes in 2 categories')
    expect(dishCountText(1, 1)).toBe('1 dish in 1 category')
    expect(readyMessage(1)).toBe('1 dish is ready to add. Imported dishes go on the menu as available. Add a photo to any dish above, or later from its Edit page.')
    expect(readyMessage(4)).toBe('4 dishes are ready to add. Imported dishes go on the menu as available. Add a photo to any dish above, or later from its Edit page.')
    expect(addedMessage(1)).toBe('Added 1 dish to your menu.')
    expect(addedMessage(4)).toBe('Added 4 dishes to your menu.')
  })
})

describe('import statuses', () => {
  it('polls only while the reader is working', () => {
    expect(IMPORT_STATUSES.filter(isWorking)).toEqual(['pending', 'processing'])
  })

  it.each([
    ['pending', 'Reading', 'bg-blue-50 text-blue-700'],
    ['processing', 'Reading', 'bg-blue-50 text-blue-700'],
    ['ready', 'Ready to check', 'bg-amber-50 text-amber-800'],
    ['failed', 'Failed', 'bg-red-50 text-red-700'],
    ['applied', 'Added to menu', 'bg-brand-tint text-brand-strong'],
    ['discarded', 'Discarded', 'bg-mist text-neutral-600'],
  ] as [ImportStatus, string, string][])('shows %s as a coloured chip with a word', (status, label, tone) => {
    expect(statusChip(status)).toEqual({ label, tone })
  })

  it('reads get_menu_import_quota()', () => {
    expect(importQuotaSchema.parse({ enabled: true, limit: 5, used: 2, activeId: null })).toEqual({
      enabled: true,
      limit: 5,
      used: 2,
      activeId: null,
    })
    expect(() => importQuotaSchema.parse({ enabled: true, limit: 5, used: 2.5, activeId: null })).toThrow()
  })
})

describe('ownImportPaths', () => {
  it("accepts the names imagePath() writes into this restaurant's imports/ folder", () => {
    const paths = [
      `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`,
      `${RID}/imports/1e4a9b63-7c2f-4d2b-8a4f-3c9d6e8f0b21.webp`,
    ]
    expect(ownImportPaths(RID, paths)).toEqual(paths)
    expect(ownImportPaths(RID, [])).toEqual([])
  })

  it('refuses anything else', () => {
    const good = `${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`
    expect(ownImportPaths(RID, [good, `0c0c0c0c-0000-4000-8000-000000000002/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/items/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.png`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/imports/0D3F8A52-6B1E-4C1A-9F3E-2B8C5D7E9A10.png`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/imports/0d3f8a52-6b1e-4c1a-9f3e-2b8c5d7e9a10.gif`])).toBeNull()
    expect(ownImportPaths(RID, [`${RID}/imports/../logo/x.png`])).toBeNull()
    expect(ownImportPaths(RID, 'not a list')).toBeNull()
    expect(ownImportPaths(RID, [42])).toBeNull()
  })
})
