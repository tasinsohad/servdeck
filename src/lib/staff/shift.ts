import type { StaffRole } from '@/lib/auth/staff'

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/

export type ShiftSource = 'manual' | 'schedule' | 'override_off' | 'override_on'

export type ShiftInput = {
  active: boolean
  role: StaffRole
  onShift: boolean
  shiftStart: string | null
  shiftEnd: string | null
  defaultShiftStart: string | null
  defaultShiftEnd: string | null
  shiftOverride: string | null
  shiftOverrideUntil: string | null
}

export type EffectiveShift = {
  onShift: boolean
  source: ShiftSource
  effectiveStart: string | null
  effectiveEnd: string | null
  usesDefault: boolean
}

/** Formats Postgres time (`10:00:00` -> `10:00`) for HTML `<input type="time">` and badges. */
export function toTimeInput(value: string | null | undefined): string {
  if (!value) return ''
  const match = TIME_RE.exec(value.trim())
  return match ? `${match[1]}:${match[2]}` : ''
}

export function normalizeSqlTime(value: string | null | undefined): string | null {
  if (!value) return null
  const match = TIME_RE.exec(value.trim())
  return match ? `${match[1]}:${match[2]}:00` : null
}

export function parseShiftTimePair(
  startRaw: unknown,
  endRaw: unknown,
): { ok: true; start: string | null; end: string | null } | { ok: false; error: string } {
  const s = typeof startRaw === 'string' ? startRaw.trim() : ''
  const e = typeof endRaw === 'string' ? endRaw.trim() : ''
  if (!s && !e) return { ok: true, start: null, end: null }
  if (!s || !e) return { ok: false, error: 'Choose both a start time and an end time.' }
  const start = normalizeSqlTime(s)
  const end = normalizeSqlTime(e)
  if (!start || !end) return { ok: false, error: 'Enter a valid time in HH:MM format.' }
  if (start === end) return { ok: false, error: 'Shift start and end times cannot be the same.' }
  return { ok: true, start, end }
}

/** Local Asia/Dhaka clock string (`HH:MM:SS`). Bangladesh has no DST (fixed UTC+6). */
export function dhakaClockTime(at: Date = new Date()): string {
  const shifted = new Date(at.getTime() + DHAKA_OFFSET_MS)
  const hh = String(shifted.getUTCHours()).padStart(2, '0')
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0')
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function isInShiftWindow(start: string | null, end: string | null, at: Date = new Date()): boolean {
  const s = normalizeSqlTime(start)
  const e = normalizeSqlTime(end)
  if (!s || !e || s === e) return false
  const local = dhakaClockTime(at)
  if (s < e) return local >= s && local < e
  return local >= s || local < e
}

export function formatShiftRange(start: string | null, end: string | null): string | null {
  const s = toTimeInput(start)
  const e = toTimeInput(end)
  return s && e ? `${s}–${e}` : null
}

/** Mirrors SQL `effective_waiter_on_shift()` synchronously for server components, polls, and UI. */
export function computeEffectiveShift(input: ShiftInput, at: Date = new Date()): EffectiveShift {
  const hasPersonal = Boolean(normalizeSqlTime(input.shiftStart) && normalizeSqlTime(input.shiftEnd))
  const effectiveStart = hasPersonal ? normalizeSqlTime(input.shiftStart) : normalizeSqlTime(input.defaultShiftStart)
  const effectiveEnd = hasPersonal ? normalizeSqlTime(input.shiftEnd) : normalizeSqlTime(input.defaultShiftEnd)
  const usesDefault = !hasPersonal && Boolean(effectiveStart && effectiveEnd)

  if (!input.active || input.role !== 'waiter') {
    return { onShift: false, source: 'manual', effectiveStart, effectiveEnd, usesDefault }
  }

  const overrideActive =
    (input.shiftOverride === 'on' || input.shiftOverride === 'off') &&
    (!input.shiftOverrideUntil || Date.parse(input.shiftOverrideUntil) > at.getTime())

  if (overrideActive) {
    return {
      onShift: input.shiftOverride === 'on',
      source: input.shiftOverride === 'on' ? 'override_on' : 'override_off',
      effectiveStart,
      effectiveEnd,
      usesDefault,
    }
  }

  if (effectiveStart && effectiveEnd) {
    return {
      onShift: isInShiftWindow(effectiveStart, effectiveEnd, at),
      source: 'schedule',
      effectiveStart,
      effectiveEnd,
      usesDefault,
    }
  }

  return { onShift: input.onShift, source: 'manual', effectiveStart: null, effectiveEnd: null, usesDefault: false }
}
