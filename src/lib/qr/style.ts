import { z } from 'zod'

// A restaurant's QR design (restaurants.qr_style, saved by managers through public.save_qr_style). null in the
// database means DEFAULT_QR_STYLE. Pure: imported by server pages, server actions and the designer in the browser.

export const DOT_STYLES = ['square', 'rounded', 'dots', 'joined'] as const
export const EYE_STYLES = ['square', 'rounded', 'round'] as const
export const CARD_TEMPLATES = ['classic', 'tent', 'sticker', 'minimal', 'banner'] as const
export const STICKER_SHAPES = ['round', 'square'] as const
export const HEADLINE_MODES = ['default', 'custom', 'none'] as const
export const HEADLINE_LANGS = ['both', 'en', 'bn'] as const

export type DotStyle = (typeof DOT_STYLES)[number]
export type EyeStyle = (typeof EYE_STYLES)[number]
export type CardTemplate = (typeof CARD_TEMPLATES)[number]

/** Dots and eyes need at least this contrast ratio (WCAG formula) against the background. */
export const MIN_CONTRAST = 4
/** The background's relative luminance must be at least this: white or a light colour. */
export const LIGHT_BACKGROUND = 0.6
export const MAX_HEADLINE = 60
export const MAX_OWN_LINE = 80
export const MAX_OWN_LINES = 2
/** The database refuses a larger qr_style (restaurants_qr_style_shape). */
export const MAX_STYLE_BYTES = 4096

export const QR_STYLE_ERRORS = {
  colour: 'Enter colours like #1A2B3C',
  contrast: 'Phones may not read this code; choose a darker colour',
  background: 'Choose a white or light background',
  headline: 'Keep the headline under 60 characters',
  headlineEmpty: 'Enter a headline or choose another option',
  line: 'Keep each line under 80 characters',
  branding: 'Your plan keeps “Powered by Servdeck” on the cards',
} as const

const HEX = /^#[0-9a-fA-F]{6}$/

/** WCAG relative luminance of a #rrggbb colour (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const channel = (offset: number) => {
    const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** Dark on light, at least MIN_CONTRAST:1. */
export function isReadable(foreground: string, background: string): boolean {
  return luminance(foreground) < luminance(background) && contrastRatio(foreground, background) >= MIN_CONTRAST
}

const hex = z.string().regex(HEX, QR_STYLE_ERRORS.colour)

export const qrStyleSchema = z
  .object({
    v: z.literal(1),
    dots: z.enum(DOT_STYLES),
    eyes: z.enum(EYE_STYLES),
    dotColor: hex,
    eyeColor: hex,
    background: hex,
    /** The Banner band and the Tent's fold line. */
    accent: hex,
    /** The restaurant logo in the middle of the code (error correction rises to H). */
    codeLogo: z.boolean(),
    template: z.enum(CARD_TEMPLATES),
    stickerShape: z.enum(STICKER_SHAPES),
    headlineMode: z.enum(HEADLINE_MODES),
    headlineLang: z.enum(HEADLINE_LANGS),
    headlineText: z.string().max(MAX_HEADLINE, QR_STYLE_ERRORS.headline),
    lines: z.array(z.string().max(MAX_OWN_LINE, QR_STYLE_ERRORS.line)).max(MAX_OWN_LINES),
    showName: z.boolean(),
    showLogo: z.boolean(),
    showLabel: z.boolean(),
    showLink: z.boolean(),
    hidePoweredBy: z.boolean(),
  })
  .strict()
  .superRefine((style, ctx) => {
    if (luminance(style.background) < LIGHT_BACKGROUND) {
      ctx.addIssue({ code: 'custom', message: QR_STYLE_ERRORS.background, path: ['background'] })
    }
    for (const key of ['dotColor', 'eyeColor'] as const) {
      if (!isReadable(style[key], style.background)) {
        ctx.addIssue({ code: 'custom', message: QR_STYLE_ERRORS.contrast, path: [key] })
      }
    }
    if (style.headlineMode === 'custom' && style.headlineText.trim() === '') {
      ctx.addIssue({ code: 'custom', message: QR_STYLE_ERRORS.headlineEmpty, path: ['headlineText'] })
    }
  })

export type QrStyle = z.infer<typeof qrStyleSchema>

/** Today's card: plain black code, Scan to order in both languages, everything shown. */
export const DEFAULT_QR_STYLE: QrStyle = {
  v: 1,
  dots: 'square',
  eyes: 'square',
  dotColor: '#000000',
  eyeColor: '#000000',
  background: '#ffffff',
  accent: '#047857',
  codeLogo: false,
  template: 'classic',
  stickerShape: 'round',
  headlineMode: 'default',
  headlineLang: 'both',
  headlineText: '',
  lines: [],
  showName: true,
  showLogo: true,
  showLabel: true,
  showLink: true,
  hidePoweredBy: false,
}

export const PALETTE_IDS = ['classic', 'emerald', 'navy', 'berry', 'cocoa'] as const
export type PaletteId = (typeof PALETTE_IDS)[number]
type Palette = Pick<QrStyle, 'dotColor' | 'eyeColor' | 'background' | 'accent'>

/** Ready palettes; every one passes the contrast rule (tests/unit/qr-style.test.ts). */
export const PALETTES: Record<PaletteId, Palette> = {
  classic: { dotColor: '#000000', eyeColor: '#000000', background: '#ffffff', accent: '#0f172a' },
  emerald: { dotColor: '#064e3b', eyeColor: '#047857', background: '#ffffff', accent: '#047857' },
  navy: { dotColor: '#1e3a8a', eyeColor: '#1e40af', background: '#eff6ff', accent: '#1e3a8a' },
  berry: { dotColor: '#7f1d1d', eyeColor: '#b91c1c', background: '#fff7ed', accent: '#b91c1c' },
  cocoa: { dotColor: '#3f2a1d', eyeColor: '#78350f', background: '#fffbeb', accent: '#78350f' },
}

/** A stored value as a style: anything invalid (or null) falls back to the default, so a card always prints. */
export function parseQrStyle(value: unknown): QrStyle {
  const parsed = qrStyleSchema.safeParse(value)
  return parsed.success ? parsed.data : DEFAULT_QR_STYLE
}

/**
 * Whether the card shows "Powered by Servdeck". Only a restaurant allowed to remove it (Part 8's
 * restaurants.qr_branding_removable) can hide it; a restaurant that lost the right (a plan change) shows it again
 * whatever it saved earlier.
 */
export function showsPoweredBy(style: QrStyle, removable: boolean): boolean {
  return !(removable && style.hidePoweredBy)
}

/** The first problem with a style, as an English message for the staff message table, or null. */
export function qrStyleProblem(value: unknown): string | null {
  const parsed = qrStyleSchema.safeParse(value)
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? 'Invalid input')
}
