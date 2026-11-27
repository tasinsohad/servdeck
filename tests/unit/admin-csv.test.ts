import { describe, it, expect } from 'vitest'
import { csvCell, csvFilename, toCsv } from '@/lib/admin/csv'

describe('CSV', () => {
  it('leaves plain values alone', () => {
    expect(csvCell('Dhaka Diner')).toBe('Dhaka Diner')
    expect(csvCell(42)).toBe('42')
    expect(csvCell(null)).toBe('')
  })

  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('Biryani, Kacchi')).toBe('"Biryani, Kacchi"')
    expect(csvCell('The "best" cafe')).toBe('"The ""best"" cafe"')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
  })

  it('stops spreadsheet formulas in text', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"')
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('\tcmd')).toBe("'\tcmd")
    expect(csvCell(-5)).toBe('-5')
  })

  it('writes a BOM, a header and CRLF line ends', () => {
    expect(toCsv(['Name', 'Tables'], [['Dhaka Diner', 6]])).toBe('﻿Name,Tables\r\nDhaka Diner,6\r\n')
  })

  it('names the file with the Dhaka date', () => {
    expect(csvFilename('restaurants', new Date('2026-11-30T20:00:00Z'))).toBe('servdeck-restaurants-2026-12-01.csv')
  })
})
