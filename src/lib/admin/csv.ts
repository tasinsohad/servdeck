type Cell = string | number | boolean | null | undefined

/** One RFC 4180 cell. Text a spreadsheet would run as a formula (= + - @ tab CR) gets a leading apostrophe. */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** CSV with CRLF line ends and a UTF-8 byte-order mark, so spreadsheet apps show Bangla names and ৳ correctly. */
export function toCsv(header: string[], rows: Cell[][]): string {
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

const DHAKA_ISO_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' })

export function csvFilename(kind: string, now: Date = new Date()): string {
  return `servdeck-${kind}-${DHAKA_ISO_DATE.format(now)}.csv`
}
