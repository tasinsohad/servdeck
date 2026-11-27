import { describe, it, expect } from 'vitest'
import { usageRows, usageTone } from '@/lib/admin/usage'

describe('usageRows', () => {
  it('lists tables, staff, dishes and storage against the limits', () => {
    expect(
      usageRows(
        { tables: 27, staff: 3, dishes: 250, storageBytes: 50 * 1048576 },
        { maxTables: 30, maxStaff: 15, maxDishes: 200, storageMb: 100, aiImportsPerMonth: 5 },
      ),
    ).toEqual([
      { kind: 'tables', label: 'Tables', used: '27', max: '30', percent: 90 },
      { kind: 'staff', label: 'Staff', used: '3', max: '15', percent: 20 },
      { kind: 'dishes', label: 'Dishes', used: '250', max: '200', percent: 100 },
      { kind: 'storage', label: 'Photo storage', used: '50.0 MB', max: '100.0 MB', percent: 50 },
    ])
  })

  it('colours usage: emerald, amber from 80 %, red at the limit', () => {
    expect(usageTone(79)).toBe('bg-brand')
    expect(usageTone(80)).toBe('bg-amber-500')
    expect(usageTone(100)).toBe('bg-red-600')
  })
})
