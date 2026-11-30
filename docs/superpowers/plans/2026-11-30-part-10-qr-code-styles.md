# QR Code Styles and Card Text Implementation Plan (Servdeck part 10)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Managers design their QR codes (dot and eye styles, colours, a logo in the middle) and cards (Classic, Tent, Sticker, Minimal, Banner; their own headline and two lines of text; what to show), see a live preview, print the cards in the same page on A4 (1/2/4/6 a page) or as 50/70/90 mm stickers, and download one table's card as PNG or SVG. "Powered by Servdeck" can be removed only where part 8 allows it.

**Architecture:** One pure renderer in `src/lib/qr/`: `renderQr(url, style, logoHref?)` draws the code from the `qrcode` package's module matrix (`QRCode.create`), and `renderCard(input, style, poweredBy)` draws the whole card as one SVG in millimetres. The same strings are the designer's live preview (browser), the print view (server), the Tables thumbnails, and the downloads (SVG as is; PNG rasterised on a canvas in the browser at 300 dpi). The design is one `restaurants.qr_style` jsonb validated by a zod schema (`src/lib/qr/style.ts`) and saved only through `public.save_qr_style`, which checks the manager (suspension-aware) and refuses hiding the branding line unless part 8's `qr_branding_removable` is true; rendering also re-applies that rule, so a downgraded restaurant shows the line again.

**Tech Stack:** Next.js 16 App Router (server components, server actions), React 19, TypeScript, Tailwind v4, Supabase Postgres (RLS, column grants, `security definer` RPC), zod 4, `qrcode` 1.5.4 (already a dependency), `sharp` 0.35.5 (already a dependency; server-side logo shrinking and the unit tests' rasteriser), `jsqr` 1.4.0 (new, **dev-only**), Vitest, pgTAP, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-qr-code-styles-design.md`. Decisions made while planning (Task 1 writes them into the spec):
1. **The designer is its own page, `/app/tables/qr` ("QR design")**, linked from the Tables header and from the print view. The print view stays at `/app/tables/print` (the existing "Print QR codes" link and the "QR codes" page), now with a layout switch. It prints with `window.print()` in that same page: no new tab, nothing else on paper (the staff layout's nav and header are already `print:hidden`). The off-screen portal of Print bill is not needed because the print view already is the page being printed.
2. **The whole card is one SVG** (text included), not HTML around an SVG code: preview, print and both downloads are then the same drawing. Text is wrapped by an average-glyph-width estimate (0.56 × font size) and a line that could still overflow is squeezed with `textLength`; the link is always one line.
3. **"Powered by Servdeck" stays on every template while it must** (also Minimal and Sticker, in small type); otherwise a Starter restaurant could drop it by choosing Minimal.
4. **Function patterns are always drawn as squares** (timing, alignment, format, version modules: `isReserved` in the matrix). Round dots on alignment patterns stopped decoding at some sizes during planning (57 of 288 combinations failed with jsQR); with square function patterns all 288 combinations of URL length × dots × eyes × logo × colours decode at 300–1200 px.
5. **Logo:** a centred square of `floor(0.34 × modules)` modules (same parity as the code), about 12 % of the code's area, always ≤ 20 %; error correction H only when a logo is drawn (M otherwise, as today). The logo comes from the restaurant logo (Settings → Logo); with no logo uploaded the switch is disabled.
6. **Background:** "white or a light colour" means relative luminance ≥ 0.6 ("Choose a white or light background"); dots and eyes must each be darker than the background with contrast ≥ 4:1 ("Phones may not read this code; choose a darker colour"). The whole card uses the code's background colour, so the code sits on the same colour as the card.
7. **Downloads** inline the logo as a 256 px PNG `data:` URI made on the server with sharp (an SVG drawn as an image, as the PNG export does, loads no outside files). Downloaded files are named `qr-<label>.png` / `.svg`.
8. **Part 3's counter (takeaway) QR** (`restaurants.takeaway_qr_code`, served on `/t/<code>`) uses the same design: its thumbnail, its card on the print view (first, before the tables, labelled "Takeaway") and its downloads. Part 3's Tables-page task was not yet written when this plan was, so Task 8 starts by checking how `takeaway-qr-card.tsx` draws its code.

## Global Constraints

- The renderer (`src/lib/qr/style.ts`, `render.ts`, `card.ts`, `layouts.ts`) is **pure**: no `server-only`, no DOM, no Node APIs, no staff dictionaries; it runs on the server and in the browser. `src/lib/qr/download.ts` is browser-only (DOM inside functions only). `src/lib/qr/settings-server.ts` is `server-only`.
- **No new runtime dependency.** `jsqr@1.4.0` goes in `devDependencies` only (exact version). Nothing is imported by guest pages (`src/app/t/...`); guest pages must not import staff dictionaries or `src/components/staff-text.tsx`.
- Style rules (copied from the spec): dots **square, rounded, round dots, joined**; eyes **square, rounded, round**; templates **Classic, Tent, Sticker (round or square), Minimal, Banner**; headline default **"Scan to order"** in English, Bangla or both, editable or removable (custom headline ≤ 60 characters); **up to two own lines, 80 characters each**, printed as typed (escaped, never interpreted); show/hide restaurant name, logo, table label, link; a few ready palettes plus custom colours; **contrast below 4:1 refused** with "Phones may not read this code; choose a darker colour"; **Reset to Servdeck default**; logo raises error correction to **H** and covers **at most 20 %** of the code.
- "Powered by Servdeck": shown on Trial and Starter; Standard, Pro and Custom can remove it; an admin can allow it per restaurant — all through part 8's `restaurants.qr_branding_removable` (boolean, readable by staff). Part 10 only **reads** it. The server refuses saving `hidePoweredBy: true` unless it is true (`branding_locked`), and `showsPoweredBy(style, removable)` decides at render time.
- Printing: A4 with 1, 2, 4 or 6 cards per page; stickers 50, 70 or 90 mm; `@page { size: A4; margin: 10mm }`; in the same page, never a new tab. Downloads: one card as PNG (300 dpi) or SVG from its row on Tables.
- Database: `restaurants.qr_style jsonb` (null = default) with a check: an object of at most 4096 bytes. Staff read it through a column grant (`grant select (qr_style)`); **no update grant** — managers save through `public.save_qr_style(p_restaurant_id uuid, p_style jsonb)` (`security definer`, `set search_path = ''`, `public.acting_staff_id(..., array['manager'])`). Never edit an applied migration; this part's migrations start at `20261207000100`.
- Staff texts in English and Bangla (`src/lib/i18n/staff/{en,bn}/tables.ts`; Bangla typed against English): every new `.tsx` under `src/app/app` goes in `GUARDED` (`tests/unit/staff-no-english.test.ts`); every new English server message gets a Bangla entry in `src/lib/i18n/staff/messages.ts` and `src/lib/qr/style.ts` joins `SOURCES` in `tests/unit/staff-messages.test.ts`. English digits only; polite আপনি. The printed card's default headline is always from the dictionaries in **both** languages (`staffText('en').tables.cardScan`, `staffText('bn').tables.cardScan`); the restaurant's own text is printed as typed.
- Code style: single quotes, no semicolons; Prettier only on `src/lib/supabase/database.types.ts`. Commits path-limited: `git add <paths> && git commit -m "<msg>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- <paths>`. Never `git add -A`, `git stash`, `git reset`, `git restore`.
- Only the database task (Task 3) runs `npm run db:push` then `npm run db:types` (then `npx prettier --write src/lib/supabase/database.types.ts`).
- e2e: always `--workers=1`; a dev server already runs on :3000 with `SERVDECK_FAKE_AI=1` (never kill it); realtime specs flake, re-run alone before calling a failure real; never run the menu-import and admin-ai-settings specs together; never touch the real owner admin account.
- Baselines that must keep passing: unit **1602** before this part (plus whatever parts 3, 8 and 9 added — take the count from `npx vitest run` before Task 2), pgTAP all PASS, `tsc` and `eslint` clean, e2e green (including `e2e/qr-print.spec.ts` and the logo check in `e2e/settings.spec.ts`).

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/qr/style.ts` | `QrStyle`, `qrStyleSchema`, `DEFAULT_QR_STYLE`, `PALETTES`, contrast (`luminance`, `contrastRatio`, `isReadable`), `parseQrStyle`, `qrStyleProblem`, `showsPoweredBy`, `QR_STYLE_ERRORS` |
| `src/lib/qr/render.ts` | `renderQr`, `qrLayers`, `logoBox`, `escapeXml`, `safeImageHref` |
| `src/lib/qr/card.ts` | `renderCard`, `CardInput`, `RenderedCard`, `headlines`, `wrapText`, `bannerInk` |
| `src/lib/qr/layouts.ts` | `PRINT_LAYOUTS`, `parseLayout`, `layoutGrid`, `paginate`, `PAGE_RULE` |
| `src/lib/qr/card-input.ts` | `cardInput()`: a `CardInput` with the dictionary texts (staff-side only) |
| `src/lib/qr/settings-server.ts` | `loadQrSettings()`, `logoDataUri()` (server-only) |
| `src/lib/qr/download.ts` | `pngSize`, `svgToPng`, `downloadSvg`, `downloadPng` (browser) |
| `tests/unit/helpers/qr-decode.ts` | `decodeSvg` (sharp → pixels → jsQR), `testLogo` |
| `supabase/migrations/20261207000100_qr_style.sql`, `supabase/tests/qr_style.test.sql` | column, check, grant, `save_qr_style` |
| `src/app/app/tables/qr/page.tsx`, `qr-designer.tsx`, `actions.ts`, `loading.tsx` | The designer |
| `src/app/app/tables/print/page.tsx`, `print-button.tsx` | Print view with layouts |
| `src/app/app/tables/page.tsx`, `table-row.tsx`, `card-download.tsx`, `actions.ts` | Styled thumbnails, downloads |
| `src/lib/app/cached-setup.ts`, `src/lib/site-server.ts` | Tables cache without QR drawings; `tableQr` removed |
| `src/lib/i18n/staff/{en,bn}/tables.ts`, `src/lib/i18n/staff/messages.ts` | Texts |
| `e2e/qr-styles.spec.ts` | End to end |

---

### Task 1: Style schema and contrast rule

**Files:**
- Create: `src/lib/qr/style.ts`, `tests/unit/qr-style.test.ts`
- Modify: `docs/superpowers/specs/2026-11-30-qr-code-styles-design.md` (the eight planning decisions)

**Interfaces:**
- Produces (exact names later tasks use):
  - constants `DOT_STYLES`, `EYE_STYLES`, `CARD_TEMPLATES`, `STICKER_SHAPES`, `HEADLINE_MODES`, `HEADLINE_LANGS`, `PALETTE_IDS`, `MIN_CONTRAST = 4`, `LIGHT_BACKGROUND = 0.6`, `MAX_HEADLINE = 60`, `MAX_OWN_LINE = 80`, `MAX_OWN_LINES = 2`, `MAX_STYLE_BYTES = 4096`
  - `type QrStyle = { v: 1; dots; eyes; dotColor; eyeColor; background; accent; codeLogo: boolean; template; stickerShape; headlineMode; headlineLang; headlineText: string; lines: string[]; showName; showLogo; showLabel; showLink: boolean; hidePoweredBy: boolean }`
  - `qrStyleSchema`, `DEFAULT_QR_STYLE`, `PALETTES: Record<PaletteId, Pick<QrStyle, 'dotColor' | 'eyeColor' | 'background' | 'accent'>>`
  - `luminance(hex): number`, `contrastRatio(a, b): number`, `isReadable(fg, bg): boolean`
  - `parseQrStyle(value: unknown): QrStyle` (invalid → default), `qrStyleProblem(value: unknown): string | null`, `showsPoweredBy(style: QrStyle, removable: boolean): boolean`
  - `QR_STYLE_ERRORS` (`colour`, `contrast`, `background`, `headline`, `headlineEmpty`, `line`, `branding`)

- [ ] **Step 1: Write the failing tests**

`tests/unit/qr-style.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  DEFAULT_QR_STYLE,
  MAX_STYLE_BYTES,
  PALETTES,
  PALETTE_IDS,
  QR_STYLE_ERRORS,
  contrastRatio,
  isReadable,
  parseQrStyle,
  qrStyleProblem,
  qrStyleSchema,
  showsPoweredBy,
  type QrStyle,
} from '@/lib/qr/style'

const style = (patch: Partial<QrStyle>): unknown => ({ ...DEFAULT_QR_STYLE, ...patch })

describe('contrast', () => {
  it('uses the WCAG formula', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })
  it('needs dark on light at 4:1 or more', () => {
    expect(isReadable('#000000', '#ffffff')).toBe(true)
    expect(isReadable('#6b6b6b', '#ffffff')).toBe(true) // 5.3:1
    expect(isReadable('#8a8a8a', '#ffffff')).toBe(false) // 3.5:1
    expect(isReadable('#ffffff', '#000000')).toBe(false) // light on dark
  })
})

describe('qrStyleSchema', () => {
  it('accepts the default and every ready palette', () => {
    expect(qrStyleSchema.safeParse(DEFAULT_QR_STYLE).success).toBe(true)
    for (const id of PALETTE_IDS) expect(qrStyleProblem(style(PALETTES[id])), id).toBeNull()
  })
  it('refuses a pair below 4:1 with the contrast message', () => {
    expect(qrStyleProblem(style({ dotColor: '#9ca3af' }))).toBe(QR_STYLE_ERRORS.contrast)
    expect(qrStyleProblem(style({ eyeColor: '#fbbf24' }))).toBe(QR_STYLE_ERRORS.contrast)
  })
  it('refuses a dark background', () => {
    expect(qrStyleProblem(style({ background: '#1f2937', dotColor: '#000000' }))).toBe(QR_STYLE_ERRORS.background)
  })
  it('refuses bad colours, long text, unknown keys and wrong types', () => {
    expect(qrStyleProblem(style({ dotColor: 'black' }))).toBe(QR_STYLE_ERRORS.colour)
    expect(qrStyleProblem(style({ dotColor: '#00000' }))).toBe(QR_STYLE_ERRORS.colour)
    expect(qrStyleProblem(style({ headlineMode: 'custom', headlineText: 'x'.repeat(61) }))).toBe(QR_STYLE_ERRORS.headline)
    expect(qrStyleProblem(style({ headlineMode: 'custom', headlineText: '   ' }))).toBe(QR_STYLE_ERRORS.headlineEmpty)
    expect(qrStyleProblem(style({ lines: ['y'.repeat(81)] }))).toBe(QR_STYLE_ERRORS.line)
    expect(qrStyleProblem(style({ lines: ['a', 'b', 'c'] }))).not.toBeNull()
    expect(qrStyleProblem({ ...DEFAULT_QR_STYLE, extra: 1 })).not.toBeNull()
    expect(qrStyleProblem(style({ dots: 'stars' as QrStyle['dots'] }))).not.toBeNull()
    expect(qrStyleProblem(style({ template: 'poster' as QrStyle['template'] }))).not.toBeNull()
    expect(qrStyleProblem(style({ v: 2 as 1 }))).not.toBeNull()
    expect(qrStyleProblem(null)).not.toBeNull()
  })
  it('keeps the largest valid style under the database size limit', () => {
    const largest = style({ headlineMode: 'custom', headlineText: 'ক'.repeat(60), lines: ['খ'.repeat(80), 'গ'.repeat(80)] })
    expect(qrStyleProblem(largest)).toBeNull()
    expect(new TextEncoder().encode(JSON.stringify(largest)).length).toBeLessThanOrEqual(MAX_STYLE_BYTES)
  })
})

describe('parseQrStyle', () => {
  it('falls back to the default for null or anything invalid', () => {
    expect(parseQrStyle(null)).toEqual(DEFAULT_QR_STYLE)
    expect(parseQrStyle({ v: 1 })).toEqual(DEFAULT_QR_STYLE)
    expect(parseQrStyle(style({ dots: 'dots' })).dots).toBe('dots')
  })
})

describe('Powered by Servdeck', () => {
  const hidden = parseQrStyle(style({ hidePoweredBy: true }))
  it('stays on cards of restaurants that may not remove it (Trial, Starter)', () => {
    expect(showsPoweredBy(hidden, false)).toBe(true)
    expect(showsPoweredBy(DEFAULT_QR_STYLE, false)).toBe(true)
  })
  it('can be removed when allowed (Standard, Pro, Custom, or an admin switch)', () => {
    expect(showsPoweredBy(hidden, true)).toBe(false)
    expect(showsPoweredBy(DEFAULT_QR_STYLE, true)).toBe(true)
  })
})
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/qr-style.test.ts`
Expected: FAIL: cannot find module `@/lib/qr/style`.

- [ ] **Step 3: Write the schema**

`src/lib/qr/style.ts`:

```ts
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
```

- [ ] **Step 4: Run the tests and the type check**

Run: `npx vitest run tests/unit/qr-style.test.ts && npx tsc --noEmit -p .`
Expected: PASS (10 tests), no `tsc` output.

- [ ] **Step 5: Write the planning decisions into the spec**

Append to `docs/superpowers/specs/2026-11-30-qr-code-styles-design.md` a section `## 7. Decisions made while planning` with the eight numbered decisions from this plan's header, worded as they are there.

- [ ] **Step 6: Commit**

```bash
git add src/lib/qr/style.ts tests/unit/qr-style.test.ts docs/superpowers/specs/2026-11-30-qr-code-styles-design.md && git commit -m "feat: QR style schema with the 4:1 contrast rule and the branding rule" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/qr/style.ts tests/unit/qr-style.test.ts docs/superpowers/specs/2026-11-30-qr-code-styles-design.md
```

---

### Task 2: The code renderer, cards and print layouts (decoded back with jsQR)

**Files:**
- Create: `src/lib/qr/render.ts`, `src/lib/qr/card.ts`, `src/lib/qr/layouts.ts`, `tests/unit/helpers/qr-decode.ts`, `tests/unit/qr-render.test.ts`, `tests/unit/qr-card.test.ts`, `tests/unit/qr-layouts.test.ts`
- Modify: `package.json`, `package-lock.json` (`jsqr` dev-only)

**Interfaces:**
- Consumes: Task 1's `QrStyle`, `DEFAULT_QR_STYLE`, `DOT_STYLES`, `EYE_STYLES`, `CARD_TEMPLATES`, `contrastRatio`.
- Produces:
  - `renderQr(url: string, style: Pick<QrStyle, 'dots' | 'eyes' | 'dotColor' | 'eyeColor' | 'background' | 'codeLogo'>, logoHref?: string | null): string` — an `<svg xmlns viewBox>` document (no width/height: it fills its container)
  - `qrLayers(url, style, logoHref?) → { size; body; modules; logo: { start; size } | null; level: 'M' | 'H' }`, `logoBox(modules)`, `LOGO_SIDE = 0.34`, `LOGO_MAX_SHARE = 0.2`, `QUIET_ZONE = 2`
  - `escapeXml(text): string`, `safeImageHref(href: string | null): string | null` (http(s) or `data:image/(png|jpeg|webp);base64,`)
  - `type CardText = { scanEn; scanBn; poweredBy }`, `type CardInput = { url; label; restaurantName; logoHref: string | null; text: CardText; a11y: { card; qr; logo } }`, `type RenderedCard = { svg; widthMm; heightMm }`
  - `renderCard(input: CardInput, style: QrStyle, poweredBy: boolean): RenderedCard` — root `<svg … width="<w>mm" height="<h>mm" role="group" aria-label={a11y.card}>`; the code is `<g role="img" aria-label={a11y.qr}><svg …>`; the restaurant logo is `<image role="img" aria-label={a11y.logo}>`
  - `headlines(style, text): string[]`, `wrapText(text, max): string[]`, `bannerInk(accent): string`
  - `PRINT_LAYOUTS = ['a4-1','a4-2','a4-4','a4-6','sticker-50','sticker-70','sticker-90']`, `type PrintLayout`, `DEFAULT_LAYOUT = 'a4-4'`, `parseLayout(value: unknown): PrintLayout`, `layoutGrid(layout) → { cols; rows; cellW; cellH; gap }` (mm), `perPage(layout)`, `paginate<T>(cards: T[], layout): T[][]`, `PAGE_RULE`
  - test helpers `decodeSvg(svg: string, widthPx = 400, half?: 'top' | 'bottom'): Promise<string | null>`, `testLogo(): Promise<string>`

Rasterising in the tests: **sharp** (already installed, used by `tests/unit/image-prep.test.ts`, so it loads in Vitest's `node` environment) renders the SVG through librsvg, including nested `<svg>`, arcs and `data:` images; `jsqr` reads the RGBA pixels. This was run during planning with exactly the code below (Tasks 1–2: 330 tests pass in about 5 s).

- [ ] **Step 1: Add the dev-only decoder**

Run: `npm install --save-dev --save-exact jsqr@1.4.0`
Expected: `package.json` gains `"jsqr": "1.4.0"` under `devDependencies` only (it ships its own types: `jsqr/dist/index.d.ts`). Check: `node -e "const p=require('./package.json');if(p.dependencies.jsqr)process.exit(1)"` exits 0.

- [ ] **Step 2: Write the test helper and the failing tests**

`tests/unit/helpers/qr-decode.ts`:

```ts
import jsQR from 'jsqr'
import sharp from 'sharp'

/**
 * Rasterises an SVG with sharp (librsvg; sharp is already a dependency) and reads it back with jsQR. `widthPx` sets
 * the raster width (a card's height follows its viewBox). `half` decodes only the top or bottom half: a tent card
 * carries two codes, and the top one is upside down. Returns the decoded text or null.
 */
export async function decodeSvg(svg: string, widthPx = 400, half?: 'top' | 'bottom'): Promise<string | null> {
  // A bare code has only a viewBox: give it a size. A card carries its size in mm (rendered at 300 dpi).
  const root = svg.slice(0, svg.indexOf('>'))
  const sized = / width="/.test(root) ? svg : svg.replace(/^<svg /, `<svg width="${widthPx}" height="${widthPx}" `)
  let image = sharp(await sharp(Buffer.from(sized), { density: 300 }).resize({ width: widthPx }).png().toBuffer())
  if (half) {
    const { width = 0, height = 0 } = await image.metadata()
    const top = half === 'top' ? 0 : Math.floor(height / 2)
    image = image.extract({ left: 0, top, width, height: Math.floor(height / 2) })
    if (half === 'top') image = sharp(await image.png().toBuffer()).rotate(180)
  }
  const { data, info } = await image.flatten({ background: '#ffffff' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height)?.data ?? null
}

/** A plain dark square as a PNG data: URI: the worst case for a logo in the middle of a code. */
export async function testLogo(): Promise<string> {
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#1f2937' } }).png().toBuffer()
  return `data:image/png;base64,${png.toString('base64')}`
}
```

`tests/unit/qr-render.test.ts` (288 decode cases: 3 URL lengths × 4 dot styles × 3 eye styles × logo on/off × 4 colour pairs, the last one just above 4:1):

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { LOGO_MAX_SHARE, escapeXml, logoBox, qrLayers, renderQr, safeImageHref } from '@/lib/qr/render'
import { DEFAULT_QR_STYLE, DOT_STYLES, EYE_STYLES, type QrStyle } from '@/lib/qr/style'
import { decodeSvg, testLogo } from './helpers/qr-decode'

const URLS = [
  'https://servdeck.app/t/0123456789abcdef0123456789abcdef',
  'http://192.168.1.20:3000/t/0123456789abcdef0123456789abcdef',
  `https://servdeck.app/t/${'a'.repeat(64)}`, // the longest code the app accepts: a larger QR version
]
// [dots, eyes, background]: black on white, two brand palettes, and a pair just above the 4:1 limit.
const COLOURS: [string, string, string][] = [
  ['#000000', '#000000', '#ffffff'],
  ['#1e3a8a', '#b91c1c', '#fef3c7'],
  ['#14532d', '#14532d', '#ecfdf5'],
  ['#6b6b6b', '#6b6b6b', '#ffffff'],
]

let logo = ''
beforeAll(async () => {
  logo = await testLogo()
})

describe('renderQr decodes back to the URL', () => {
  const cases = URLS.flatMap((url) =>
    DOT_STYLES.flatMap((dots) =>
      EYE_STYLES.flatMap((eyes) =>
        [false, true].flatMap((codeLogo) => COLOURS.map((colours) => ({ url, dots, eyes, codeLogo, colours }))),
      ),
    ),
  )
  it('covers every combination', () => {
    expect(cases).toHaveLength(3 * 4 * 3 * 2 * 4)
  })
  it.each(cases.map((c) => [`${c.dots}/${c.eyes}/${c.codeLogo ? 'logo' : 'plain'}/${c.colours.join(',')}/${c.url.length}`, c]))(
    '%s',
    async (_name, { url, dots, eyes, codeLogo, colours: [dotColor, eyeColor, background] }) => {
      const style: QrStyle = { ...DEFAULT_QR_STYLE, dots, eyes, codeLogo, dotColor, eyeColor, background }
      expect(await decodeSvg(renderQr(url, style, codeLogo ? logo : null))).toBe(url)
    },
  )
})

describe('the logo', () => {
  it('raises error correction to H and covers at most 20 % of the code', () => {
    for (const url of URLS) {
      const plain = qrLayers(url, { ...DEFAULT_QR_STYLE, codeLogo: true }, null)
      expect(plain.level).toBe('M')
      expect(plain.logo).toBeNull()
      const withLogo = qrLayers(url, { ...DEFAULT_QR_STYLE, codeLogo: true }, logo)
      expect(withLogo.level).toBe('H')
      const box = withLogo.logo!
      expect((box.size * box.size) / (withLogo.modules * withLogo.modules)).toBeLessThanOrEqual(LOGO_MAX_SHARE)
      expect(withLogo.body).toContain('<image href="data:image/png;base64,')
    }
  })
  it('sits exactly in the middle', () => {
    for (const modules of [21, 25, 33, 37, 41, 57]) {
      const box = logoBox(modules)
      expect(box.start * 2 + box.size).toBe(modules)
      expect(Number.isInteger(box.start)).toBe(true)
    }
  })
  it('is left out when codeLogo is off, and an unsafe link is never drawn', () => {
    expect(qrLayers(URLS[0], DEFAULT_QR_STYLE, logo).body).not.toContain('<image')
    expect(qrLayers(URLS[0], { ...DEFAULT_QR_STYLE, codeLogo: true }, 'javascript:alert(1)').body).not.toContain('<image')
    expect(safeImageHref('https://x.supabase.co/storage/v1/object/public/menu-images/r/logo/a.webp')).not.toBeNull()
    expect(safeImageHref('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
  })
})

describe('escapeXml', () => {
  it('escapes markup and quotes', () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })
})
```

`tests/unit/qr-card.test.ts`:

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import { bannerInk, headlines, renderCard, wrapText, type CardInput } from '@/lib/qr/card'
import { CARD_TEMPLATES, DEFAULT_QR_STYLE, type QrStyle } from '@/lib/qr/style'
import { decodeSvg, testLogo } from './helpers/qr-decode'

const URL = 'https://servdeck.app/t/0123456789abcdef0123456789abcdef'
const TEXT = { scanEn: 'Scan to order', scanBn: 'অর্ডার করতে স্ক্যান করুন', poweredBy: 'powered by Servdeck' }
let input: CardInput

beforeAll(async () => {
  input = {
    url: URL,
    label: 'T4',
    restaurantName: 'Dhaka Grill',
    logoHref: await testLogo(),
    text: TEXT,
    a11y: { card: 'Card for T4', qr: 'QR code for T4', logo: 'Dhaka Grill logo' },
  }
})

const card = (patch: Partial<QrStyle>, poweredBy = true) => renderCard(input, { ...DEFAULT_QR_STYLE, ...patch }, poweredBy)

describe('every template prints a code that reads back as the URL', () => {
  const cases = CARD_TEMPLATES.flatMap((template) =>
    (template === 'sticker' ? (['round', 'square'] as const) : (['round'] as const)).flatMap((stickerShape) =>
      [false, true].map((codeLogo) => ({ template, stickerShape, codeLogo })),
    ),
  )
  it.each(cases.map((c) => [`${c.template}/${c.stickerShape}/${c.codeLogo}`, c]))('%s', async (_name, patch) => {
    const { svg } = card({ ...patch, dots: 'rounded', eyes: 'round', dotColor: '#1e3a8a', eyeColor: '#b91c1c', background: '#fef3c7' })
    if (patch.template === 'tent') {
      // Both faces of the fold carry the code; the top one is upside down.
      expect(await decodeSvg(svg, 900, 'bottom')).toBe(URL)
      expect(await decodeSvg(svg, 900, 'top')).toBe(URL)
    } else {
      expect(await decodeSvg(svg, 900)).toBe(URL)
    }
  })
})

describe('card text', () => {
  it('classic is today\'s card: logo, name, label, both headlines, link, branding', () => {
    const { svg, widthMm } = card({})
    expect(widthMm).toBe(90)
    for (const text of ['Dhaka Grill', '>T4<', 'Scan to order', 'অর্ডার করতে স্ক্যান করুন', URL, 'powered by Servdeck']) {
      expect(svg).toContain(text)
    }
    expect(svg).toContain('aria-label="Dhaka Grill logo"')
    expect(svg).toContain('role="img" aria-label="QR code for T4"')
  })
  it('shows a custom headline and own lines as typed, escaped', () => {
    const { svg } = card({ headlineMode: 'custom', headlineText: 'Order here', lines: ['Wi-Fi: Cafe-Guest', '<b>Ask</b> us'] })
    expect(svg).toContain('Order here')
    expect(svg).not.toContain('Scan to order')
    expect(svg).toContain('Wi-Fi: Cafe-Guest')
    expect(svg).toContain('&lt;b&gt;Ask&lt;/b&gt; us')
    expect(svg).not.toContain('<b>')
  })
  it('hides what is switched off', () => {
    const { svg } = card({ showName: false, showLogo: false, showLabel: false, showLink: false, headlineMode: 'none' }, false)
    for (const text of ['Dhaka Grill', '>T4<', 'Scan to order', URL, 'powered by Servdeck', 'Dhaka Grill logo']) {
      expect(svg).not.toContain(text)
    }
  })
  it('keeps the branding line on every template when it must stay', () => {
    for (const template of CARD_TEMPLATES) expect(card({ template }).svg, template).toContain('powered by Servdeck')
  })
  it('minimal shows only the code and the label (and the required branding)', () => {
    const { svg } = card({ template: 'minimal', lines: ['Wi-Fi: Cafe-Guest'] }, false)
    expect(svg).toContain('>T4<')
    for (const text of ['Dhaka Grill', 'Scan to order', 'Wi-Fi', URL]) expect(svg).not.toContain(text)
  })
  it('banner puts the headline in a coloured band, once', () => {
    const { svg } = card({ template: 'banner', accent: '#b91c1c', headlineMode: 'custom', headlineText: 'Order here' })
    expect(svg).toContain('fill="#b91c1c"')
    expect(svg.split('Order here')).toHaveLength(2)
    expect(bannerInk('#b91c1c')).toBe('#ffffff')
    expect(bannerInk('#fde68a')).toBe('#111111')
  })
  it('tent has the same face twice, one turned for the fold', () => {
    const { svg, heightMm } = card({ template: 'tent' })
    expect(svg.split('Dhaka Grill<')).toHaveLength(3)
    expect(svg).toContain('rotate(180')
    expect(heightMm).toBeGreaterThan(150)
  })
  it('stickers are 70 mm, round or square', () => {
    expect(card({ template: 'sticker', stickerShape: 'round' }).svg).toContain('<circle')
    const square = card({ template: 'sticker', stickerShape: 'square' })
    expect([square.widthMm, square.heightMm]).toEqual([70, 70])
  })
})

describe('headlines and wrapping', () => {
  it('picks the language', () => {
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineLang: 'en' }, TEXT)).toEqual(['Scan to order'])
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineLang: 'bn' }, TEXT)).toEqual(['অর্ডার করতে স্ক্যান করুন'])
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineMode: 'none' }, TEXT)).toEqual([])
  })
  it('wraps on words and cuts long words', () => {
    expect(wrapText('Ask us about today\'s special', 12)).toEqual(['Ask us about', 'today\'s', 'special'])
    expect(wrapText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
    expect(wrapText('   ', 10)).toEqual([])
  })
})
```

`tests/unit/qr-layouts.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { DEFAULT_LAYOUT, PAGE_RULE, PRINT_LAYOUTS, layoutGrid, paginate, parseLayout, perPage } from '@/lib/qr/layouts'

describe('print layouts', () => {
  it('puts 1, 2, 4 or 6 cards on an A4 page', () => {
    expect(['a4-1', 'a4-2', 'a4-4', 'a4-6'].map((layout) => perPage(parseLayout(layout)))).toEqual([1, 2, 4, 6])
  })
  it('prints stickers at their real size in a grid that fits A4 (190 × 277 mm inside the margins)', () => {
    expect(layoutGrid('sticker-50')).toMatchObject({ cols: 3, rows: 5, cellW: 50, cellH: 50 })
    expect(layoutGrid('sticker-70')).toMatchObject({ cols: 2, rows: 3, cellW: 70, cellH: 70 })
    expect(layoutGrid('sticker-90')).toMatchObject({ cols: 2, rows: 2, cellW: 90, cellH: 90 })
    for (const layout of PRINT_LAYOUTS) {
      const grid = layoutGrid(layout)
      expect(grid.cols * grid.cellW + (grid.cols - 1) * grid.gap, layout).toBeLessThanOrEqual(190.001)
      expect(grid.rows * grid.cellH + (grid.rows - 1) * grid.gap, layout).toBeLessThanOrEqual(277.001)
    }
  })
  it('falls back to 4 a page for anything unknown', () => {
    expect(parseLayout('a3-9')).toBe(DEFAULT_LAYOUT)
    expect(parseLayout(undefined)).toBe('a4-4')
  })
  it('splits cards into pages', () => {
    expect(paginate([1, 2, 3, 4, 5, 6, 7], 'a4-6')).toEqual([[1, 2, 3, 4, 5, 6], [7]])
    expect(paginate([], 'a4-1')).toEqual([])
  })
  it('sets A4 with 10 mm margins', () => {
    expect(PAGE_RULE).toBe('@page { size: A4; margin: 10mm }')
  })
})
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run tests/unit/qr-render.test.ts tests/unit/qr-card.test.ts tests/unit/qr-layouts.test.ts`
Expected: FAIL: cannot find modules `@/lib/qr/render`, `@/lib/qr/card`, `@/lib/qr/layouts`.

- [ ] **Step 4: Write the code renderer**

`src/lib/qr/render.ts`:

```ts
import QRCode from 'qrcode'
import type { DotStyle, EyeStyle, QrStyle } from './style'

// Draws a QR code as SVG from the qrcode package's module matrix. Pure (no DOM, no Node APIs): the print view
// renders it on the server, the designer's live preview in the browser. One SVG user unit = one module.

/** Light modules around the code, in modules. */
export const QUIET_ZONE = 2
/** The logo square's side as a share of the code's side (≈ 12 % of the area; never more than 20 %). */
export const LOGO_SIDE = 0.34
export const LOGO_MAX_SHARE = 0.2

type Box = { start: number; size: number }
export type QrLayers = { size: number; body: string; modules: number; logo: Box | null; level: 'M' | 'H' }

const r3 = (value: number) => Math.round(value * 1000) / 1000

/** The centred square left empty for the logo: `size` modules a side, starting at module `start`. */
export function logoBox(modules: number): Box {
  let size = Math.floor(modules * LOGO_SIDE)
  if (size % 2 !== modules % 2) size -= 1 // same parity as the code, so the box sits exactly in the middle
  return { start: (modules - size) / 2, size }
}

/** Escapes text for SVG/XML content and attribute values. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Only web and inline image links reach an SVG href. */
export function safeImageHref(href: string | null): string | null {
  if (!href) return null
  return /^https?:\/\//i.test(href) || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(href) ? href : null
}

function inEye(row: number, col: number, n: number): boolean {
  return (row < 7 && col < 7) || (row < 7 && col >= n - 7) || (row >= n - 7 && col < 7)
}

// Every subpath is drawn clockwise, so overlapping shapes (joined dots) add up under the nonzero fill rule.
function dotPath(x: number, y: number, style: DotStyle, dark: (dRow: number, dCol: number) => boolean): string {
  switch (style) {
    case 'square':
      return `M${x},${y}h1v1h-1z`
    case 'rounded':
      return roundedSquare(x, y, 1, 0.3)
    case 'dots':
      return `M${r3(x + 0.05)},${r3(y + 0.5)}a.45,.45 0 1 1 .9,0a.45,.45 0 1 1 -.9,0z`
    case 'joined': {
      let d = `M${x},${r3(y + 0.5)}a.5,.5 0 1 1 1,0a.5,.5 0 1 1 -1,0z`
      if (dark(0, 1)) d += `M${r3(x + 0.5)},${y}h1v1h-1z`
      if (dark(1, 0)) d += `M${x},${r3(y + 0.5)}h1v1h-1z`
      return d
    }
  }
}

function roundedSquare(x: number, y: number, side: number, r: number, counterClockwise = false): string {
  const e = r3(side - 2 * r)
  if (!counterClockwise) {
    return `M${r3(x + r)},${y}h${e}a${r},${r} 0 0 1 ${r},${r}v${e}a${r},${r} 0 0 1 -${r},${r}h-${e}a${r},${r} 0 0 1 -${r},-${r}v-${e}a${r},${r} 0 0 1 ${r},-${r}z`
  }
  return `M${r3(x + r)},${y}a${r},${r} 0 0 0 -${r},${r}v${e}a${r},${r} 0 0 0 ${r},${r}h${e}a${r},${r} 0 0 0 ${r},-${r}v-${e}a${r},${r} 0 0 0 -${r},-${r}z`
}

/** A corner eye: a 7×7 ring (drawn with its hole, evenodd) and a 3×3 pupil. */
function eyePaths(x: number, y: number, style: EyeStyle): { ring: string; pupil: string } {
  switch (style) {
    case 'square':
      return { ring: `M${x},${y}h7v7h-7zM${x + 1},${y + 1}v5h5v-5z`, pupil: `M${x + 2},${y + 2}h3v3h-3z` }
    case 'rounded':
      return { ring: roundedSquare(x, y, 7, 2) + roundedSquare(x + 1, y + 1, 5, 1.5, true), pupil: roundedSquare(x + 2, y + 2, 3, 1) }
    case 'round':
      return {
        ring: `M${x},${y + 3.5}a3.5,3.5 0 1 1 7,0a3.5,3.5 0 1 1 -7,0zM${x + 1},${y + 3.5}a2.5,2.5 0 1 0 5,0a2.5,2.5 0 1 0 -5,0z`,
        pupil: `M${x + 2},${y + 3.5}a1.5,1.5 0 1 1 3,0a1.5,1.5 0 1 1 -3,0z`,
      }
  }
}

type CodeStyle = Pick<QrStyle, 'dots' | 'eyes' | 'dotColor' | 'eyeColor' | 'background' | 'codeLogo'>

/**
 * The code's drawing without the outer <svg>, so a card can place it. With a logo (style.codeLogo and an href) the
 * error correction rises to H and the modules under the logo are left out (at most LOGO_MAX_SHARE of the code).
 * Function patterns (timing, alignment, format) are always drawn as squares: decoders look for their exact shape.
 */
export function qrLayers(url: string, style: CodeStyle, logoHref: string | null = null): QrLayers {
  const href = style.codeLogo ? safeImageHref(logoHref) : null
  const level = href ? 'H' : 'M'
  const matrix = QRCode.create(url, { errorCorrectionLevel: level }).modules
  const n = matrix.size
  const box = href ? logoBox(n) : null
  const covered = (row: number, col: number) =>
    box !== null && row >= box.start && row < box.start + box.size && col >= box.start && col < box.start + box.size
  const isDark = (row: number, col: number) =>
    row >= 0 && col >= 0 && row < n && col < n && matrix.get(row, col) === 1 && !inEye(row, col, n) && !covered(row, col)

  let dots = ''
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!isDark(row, col)) continue
      const shape = matrix.isReserved(row, col) ? 'square' : style.dots
      dots += dotPath(col + QUIET_ZONE, row + QUIET_ZONE, shape, (dRow, dCol) => isDark(row + dRow, col + dCol))
    }
  }
  let ring = ''
  let pupil = ''
  for (const [row, col] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    const eye = eyePaths(col + QUIET_ZONE, row + QUIET_ZONE, style.eyes)
    ring += eye.ring
    pupil += eye.pupil
  }

  const size = n + 2 * QUIET_ZONE
  let body =
    `<rect width="${size}" height="${size}" fill="${escapeXml(style.background)}"/>` +
    `<path fill="${escapeXml(style.dotColor)}" d="${dots}"/>` +
    `<path fill="${escapeXml(style.eyeColor)}" fill-rule="evenodd" d="${ring}"/>` +
    `<path fill="${escapeXml(style.eyeColor)}" d="${pupil}"/>`
  if (box && href) {
    const at = box.start + QUIET_ZONE + 0.5
    const side = box.size - 1
    body += `<image href="${escapeXml(href)}" x="${at}" y="${at}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"/>`
  }
  return { size, body, modules: n, logo: box, level }
}

/** The QR code alone as an SVG document (scales to its container: viewBox only). */
export function renderQr(url: string, style: CodeStyle, logoHref: string | null = null): string {
  const { size, body } = qrLayers(url, style, logoHref)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">${body}</svg>`
}
```

- [ ] **Step 5: Write the card renderer**

`src/lib/qr/card.ts`:

```ts
import { escapeXml, qrLayers, safeImageHref } from './render'
import { contrastRatio, type QrStyle } from './style'

// A whole printable card as one SVG document, in millimetres (one user unit = 1 mm). Pure: the print view (server),
// the designer preview (browser) and the PNG/SVG downloads all draw the same card.

export type CardText = { scanEn: string; scanBn: string; poweredBy: string }
export type CardInput = {
  url: string
  /** A table label ("T4"), or part 3's counter QR label. */
  label: string
  restaurantName: string
  /** The restaurant logo: its public URL on screen, a data: URI in downloads (an SVG image loads nothing else). */
  logoHref: string | null
  /** The default headline and the branding line, from the staff dictionaries (both languages). */
  text: CardText
  /** Accessible names (staff language). */
  a11y: { card: string; qr: string; logo: string }
}
export type RenderedCard = { svg: string; widthMm: number; heightMm: number }

const FONT = "Inter, 'Noto Sans Bengali', system-ui, sans-serif"
/** Average glyph width as a share of the font size: enough to wrap and fit text without measuring it. */
const CHAR = 0.56
const INK = '#111111'
const MUTED = '#444444'
const GAP = 3

type Block = { h: number; draw: (top: number) => string }

const r2 = (value: number) => Math.round(value * 100) / 100

/** Greedy word wrap to at most `max` characters a line; longer words are cut. */
export function wrapText(text: string, max: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    let rest = word
    while (rest.length > max) {
      if (line) lines.push(line)
      lines.push(rest.slice(0, max))
      line = ''
      rest = rest.slice(max)
    }
    if (!line) line = rest
    else if (line.length + 1 + rest.length <= max) line += ` ${rest}`
    else {
      lines.push(line)
      line = rest
    }
  }
  if (line) lines.push(line)
  return lines
}

function textLine(text: string, cx: number, top: number, size: number, width: number, weight: number, fill: string): string {
  const fit = text.length * size * CHAR > width ? ` textLength="${r2(width)}" lengthAdjust="spacingAndGlyphs"` : ''
  return `<text x="${r2(cx)}" y="${r2(top + size * 0.85)}" text-anchor="middle" font-size="${size}" font-weight="${weight}" fill="${fill}"${fit}>${escapeXml(text)}</text>`
}

function textBlock(text: string, cx: number, width: number, size: number, weight: number, fill: string, maxLines = 3): Block | null {
  const lines = wrapText(text, Math.max(4, Math.floor(width / (size * CHAR)))).slice(0, maxLines)
  if (lines.length === 0) return null
  const lineHeight = size * 1.25
  return {
    h: lines.length * lineHeight,
    draw: (top) => lines.map((line, i) => textLine(line, cx, top + i * lineHeight, size, width, weight, fill)).join(''),
  }
}

/** One line that is never wrapped: squeezed to the width when it would overflow (the link). */
function singleLine(text: string, cx: number, width: number, size: number, fill: string): Block {
  return { h: size * 1.25, draw: (top) => textLine(text, cx, top, size, width, 400, fill) }
}

/** The headline lines the style asks for. */
export function headlines(style: QrStyle, text: CardText): string[] {
  if (style.headlineMode === 'none') return []
  if (style.headlineMode === 'custom') return style.headlineText.trim() ? [style.headlineText.trim()] : []
  if (style.headlineLang === 'en') return [text.scanEn]
  if (style.headlineLang === 'bn') return [text.scanBn]
  return [text.scanEn, text.scanBn]
}

function qrBlock(input: CardInput, style: QrStyle, cx: number, side: number): Block {
  const layers = qrLayers(input.url, style, input.logoHref)
  return {
    h: side,
    draw: (top) =>
      `<g role="img" aria-label="${escapeXml(input.a11y.qr)}"><svg x="${r2(cx - side / 2)}" y="${r2(top)}" width="${side}" height="${side}" viewBox="0 0 ${layers.size} ${layers.size}">${layers.body}</svg></g>`,
  }
}

function labelBlock(label: string, cx: number, size: number, maxWidth: number): Block {
  const w = Math.min(maxWidth, Math.max(size * 2.2, label.length * size * CHAR + size * 1.6))
  const h = size * 1.5
  return {
    h,
    draw: (top) =>
      `<rect x="${r2(cx - w / 2)}" y="${r2(top)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(h / 4)}" fill="none" stroke="${INK}" stroke-width="0.4"/>` +
      textLine(label, cx, top + (h - size * 1.05) / 2, size, w - size, 700, INK),
  }
}

function logoBlock(input: CardInput, cx: number, side: number): Block | null {
  const href = safeImageHref(input.logoHref)
  if (!href) return null
  return {
    h: side,
    draw: (top) =>
      `<image role="img" aria-label="${escapeXml(input.a11y.logo)}" href="${escapeXml(href)}" x="${r2(cx - side / 2)}" y="${r2(top)}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid meet"/>`,
  }
}

function stack(blocks: (Block | null)[], top: number, gap = GAP): { h: number; body: string } {
  let y = top
  let body = ''
  for (const block of blocks) {
    if (!block) continue
    body += block.draw(y)
    y += block.h + gap
  }
  return { h: y - top - gap, body }
}

type FaceOptions = { width: number; qr: number; headline: boolean; poweredBy: boolean }

/** Classic, Tent and Banner share this face: logo, name, label, code, headline, own lines, link, branding. */
function face(input: CardInput, style: QrStyle, { width, qr, headline, poweredBy }: FaceOptions): (Block | null)[] {
  const cx = width / 2
  const inner = width - 12
  const heads = headline ? headlines(style, input.text) : []
  return [
    style.showLogo ? logoBlock(input, cx, 14) : null,
    style.showName ? textBlock(input.restaurantName, cx, inner, 5.5, 600, INK, 2) : null,
    style.showLabel ? labelBlock(input.label, cx, 8, inner) : null,
    qrBlock(input, style, cx, qr),
    ...heads.map((line) => textBlock(line, cx, inner, 5, 600, INK, 2)),
    ...style.lines.filter((line) => line.trim()).map((line) => textBlock(line, cx, inner, 3.8, 400, INK, 3)),
    style.showLink ? singleLine(input.url, cx, inner, 2.6, MUTED) : null,
    poweredBy ? textBlock(input.text.poweredBy, cx, inner, 2.6, 400, MUTED, 1) : null,
  ]
}

function documentSvg(input: CardInput, width: number, height: number, body: string): RenderedCard {
  const w = r2(width)
  const h = r2(height)
  return {
    widthMm: w,
    heightMm: h,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}mm" height="${h}mm" role="group" aria-label="${escapeXml(input.a11y.card)}" font-family="${escapeXml(FONT)}">` +
      body +
      '</svg>',
  }
}

/** White or near-black text on the banner colour, whichever reads better. */
export function bannerInk(accent: string): string {
  return contrastRatio('#ffffff', accent) >= contrastRatio(INK, accent) ? '#ffffff' : INK
}

const PAD = 6

/** Draws one card. `poweredBy` comes from showsPoweredBy(style, removable): the server decides, never the form. */
export function renderCard(input: CardInput, style: QrStyle, poweredBy: boolean): RenderedCard {
  const bg = escapeXml(style.background)
  switch (style.template) {
    case 'classic': {
      const W = 90
      const content = stack(face(input, style, { width: W, qr: 60, headline: true, poweredBy }), PAD)
      const H = content.h + 2 * PAD
      return documentSvg(
        input,
        W,
        H,
        `<rect x="0.2" y="0.2" width="${W - 0.4}" height="${r2(H - 0.4)}" rx="3" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>${content.body}`,
      )
    }
    case 'banner': {
      const W = 90
      const heads = headlines(style, input.text)
      const ink = bannerInk(style.accent)
      const band = stack(heads.map((line) => textBlock(line, W / 2, W - 12, 6, 700, ink, 2)), 5, 1.5)
      const bandH = heads.length ? band.h + 10 : 8
      const content = stack(face(input, style, { width: W, qr: 60, headline: false, poweredBy }), bandH + PAD)
      const H = bandH + content.h + 2 * PAD
      return documentSvg(
        input,
        W,
        H,
        `<rect width="${W}" height="${r2(H)}" fill="${bg}"/><rect width="${W}" height="${r2(bandH)}" fill="${escapeXml(style.accent)}"/>${band.body}${content.body}`,
      )
    }
    case 'tent': {
      // Folds along the dashed line into a standing tent: the top half is the same face turned upside down.
      const W = 100
      const content = stack(face(input, style, { width: W, qr: 56, headline: true, poweredBy }), PAD)
      const half = content.h + 2 * PAD
      return documentSvg(
        input,
        W,
        half * 2,
        `<rect width="${W}" height="${r2(half * 2)}" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>` +
          `<g transform="rotate(180 ${W / 2} ${r2(half / 2)})" aria-hidden="true">${content.body}</g>` +
          `<line x1="0" y1="${r2(half)}" x2="${W}" y2="${r2(half)}" stroke="${escapeXml(style.accent)}" stroke-width="0.4" stroke-dasharray="2 1.5"/>` +
          `<g transform="translate(0 ${r2(half)})">${content.body}</g>`,
      )
    }
    case 'minimal': {
      const W = 70
      const content = stack(
        [
          style.showLabel ? labelBlock(input.label, W / 2, 8, W - 8) : null,
          qrBlock(input, style, W / 2, 58),
          poweredBy ? textBlock(input.text.poweredBy, W / 2, W - 8, 2.4, 400, MUTED, 1) : null,
        ],
        4,
      )
      const H = content.h + 8
      return documentSvg(input, W, H, `<rect width="${W}" height="${r2(H)}" fill="${bg}"/>${content.body}`)
    }
    case 'sticker': {
      // Label, code, first headline line and (when required) the branding line, centred on a 70 mm sticker.
      const D = 70
      const round = style.stickerShape === 'round'
      const head = headlines(style, input.text)[0]
      const blocks = [
        style.showLabel ? labelBlock(input.label, D / 2, round ? 5.5 : 6, round ? 34 : 60) : null,
        qrBlock(input, style, D / 2, round ? 38 : 44),
        head ? textBlock(head, D / 2, round ? 44 : 60, round ? 3.6 : 4, 600, INK, 1) : null,
        poweredBy ? textBlock(input.text.poweredBy, D / 2, round ? 36 : 60, 2.2, 400, MUTED, 1) : null,
      ]
      const measured = stack(blocks, 0, 2)
      const content = stack(blocks, (D - measured.h) / 2, 2)
      const shape = round
        ? `<circle cx="${D / 2}" cy="${D / 2}" r="${D / 2 - 0.2}" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>`
        : `<rect x="0.2" y="0.2" width="${D - 0.4}" height="${D - 0.4}" rx="4" fill="${bg}" stroke="#d4d4d4" stroke-width="0.4"/>`
      return documentSvg(input, D, D, shape + content.body)
    }
  }
}
```

- [ ] **Step 6: Write the print layouts**

`src/lib/qr/layouts.ts`:

```ts
// How cards go on paper. Everything prints on A4 with 10 mm margins: whole cards 1, 2, 4 or 6 to a page, or square
// stickers of 50, 70 or 90 mm in a grid. A card keeps its proportions and is scaled to fit its cell.

export const PRINT_LAYOUTS = ['a4-1', 'a4-2', 'a4-4', 'a4-6', 'sticker-50', 'sticker-70', 'sticker-90'] as const
export type PrintLayout = (typeof PRINT_LAYOUTS)[number]
export const DEFAULT_LAYOUT: PrintLayout = 'a4-4'

const PAGE = { w: 210, h: 297, margin: 10 }
const STICKER_GAP = 4

export type Grid = { cols: number; rows: number; cellW: number; cellH: number; gap: number }

export function parseLayout(value: unknown): PrintLayout {
  return PRINT_LAYOUTS.includes(value as PrintLayout) ? (value as PrintLayout) : DEFAULT_LAYOUT
}

export function layoutGrid(layout: PrintLayout): Grid {
  const w = PAGE.w - 2 * PAGE.margin
  const h = PAGE.h - 2 * PAGE.margin
  if (layout.startsWith('sticker-')) {
    const size = Number(layout.slice('sticker-'.length))
    const fit = (room: number) => Math.floor((room + STICKER_GAP) / (size + STICKER_GAP))
    return { cols: fit(w), rows: fit(h), cellW: size, cellH: size, gap: STICKER_GAP }
  }
  const [cols, rows] = { 'a4-1': [1, 1], 'a4-2': [1, 2], 'a4-4': [2, 2], 'a4-6': [2, 3] }[layout as 'a4-1']
  const gap = cols * rows === 1 ? 0 : 6
  return { cols, rows, cellW: (w - (cols - 1) * gap) / cols, cellH: (h - (rows - 1) * gap) / rows, gap }
}

export function perPage(layout: PrintLayout): number {
  const grid = layoutGrid(layout)
  return grid.cols * grid.rows
}

/** Cards split into pages. */
export function paginate<T>(cards: T[], layout: PrintLayout): T[][] {
  const size = perPage(layout)
  const pages: T[][] = []
  for (let i = 0; i < cards.length; i += size) pages.push(cards.slice(i, i + size))
  return pages
}

/** The print page rule: A4 with the margins the grid assumes. */
export const PAGE_RULE = `@page { size: A4; margin: ${PAGE.margin}mm }`
```

- [ ] **Step 7: Run the tests, the type check and the linter**

Run: `npx vitest run tests/unit/qr-render.test.ts tests/unit/qr-card.test.ts tests/unit/qr-layouts.test.ts && npx tsc --noEmit -p . && npx eslint src/lib/qr tests/unit/qr-*.test.ts tests/unit/helpers/qr-decode.ts`
Expected: PASS (qr-render 293, qr-card 22, qr-layouts 5), no `tsc` or `eslint` output. If a decode case fails, do not loosen the test: the function patterns must stay square (`matrix.isReserved`), the logo box must stay ≤ 20 %.

- [ ] **Step 8: Check the renderer is usable in the browser bundle**

Run: `grep -n "server-only\|node:\|from 'fs'" src/lib/qr/style.ts src/lib/qr/render.ts src/lib/qr/card.ts src/lib/qr/layouts.ts`
Expected: no output. (`qrcode`'s `package.json` maps `./lib/index.js` to `./lib/browser.js` for browsers, so `import QRCode from 'qrcode'` works in client components; Task 5's `npm run build` confirms it.)

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json src/lib/qr/render.ts src/lib/qr/card.ts src/lib/qr/layouts.ts tests/unit/helpers/qr-decode.ts tests/unit/qr-render.test.ts tests/unit/qr-card.test.ts tests/unit/qr-layouts.test.ts && git commit -m "feat: styled QR codes and cards drawn as SVG, checked by decoding every style with jsQR" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- package.json package-lock.json src/lib/qr/render.ts src/lib/qr/card.ts src/lib/qr/layouts.ts tests/unit/helpers/qr-decode.ts tests/unit/qr-render.test.ts tests/unit/qr-card.test.ts tests/unit/qr-layouts.test.ts
```

---

### Task 3: Database: `qr_style` and `save_qr_style`

**Files:**
- Create: `supabase/migrations/20261207000100_qr_style.sql`, `supabase/tests/qr_style.test.sql`
- Modify: `src/lib/supabase/database.types.ts` (generated)

**Interfaces:**
- Consumes: part 8's `restaurants.qr_branding_removable boolean` (staff-readable) and its `restaurant_plan` values `starter` / `standard`; `public.acting_staff_id(uuid, public.staff_role[])` (raises `not_allowed` / `restaurant_inactive`, errcode 42501).
- Produces:
  - column `public.restaurants.qr_style jsonb` (null = default), check `restaurants_qr_style_shape`, `grant select (qr_style) … to authenticated`
  - `public.save_qr_style(p_restaurant_id uuid, p_style jsonb) returns void` — errors: `not_allowed` / `restaurant_inactive` (42501), `invalid_style` (22023, not an object), `branding_locked` (42501, `hidePoweredBy: true` while `qr_branding_removable` is not true), check violation 23514 (over 4096 bytes); `p_style = null` resets to the default
  - generated types: `Database['public']['Tables']['restaurants']['Row']['qr_style']: Json | null`, `Functions['save_qr_style']['Args'] = { p_restaurant_id: string; p_style: Json }`

- [ ] **Step 1: Write the pgTAP test**

`supabase/tests/qr_style.test.sql`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-0000000000a1', 'p10qr-mona@example.com'),
  ('e1000000-0000-0000-0000-0000000000a2', 'p10qr-kabir@example.com'),
  ('e1000000-0000-0000-0000-0000000000b1', 'p10qr-other@example.com');
insert into public.restaurants (id, name, slug) values
  ('e1e1e1e1-0000-0000-0000-000000000001', 'P10 QR Alpha', 'p10qr-alpha-test'),
  ('e1e1e1e1-0000-0000-0000-000000000002', 'P10 QR Beta', 'p10qr-beta-test');
insert into public.staff (id, restaurant_id, user_id, name, role, phone, is_owner, on_shift) values
  ('e1100000-0000-0000-0000-0000000000a1', 'e1e1e1e1-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-0000000000a1', 'QR Mona', 'manager', null, true, false),
  ('e1100000-0000-0000-0000-0000000000a2', 'e1e1e1e1-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-0000000000a2', 'QR Kabir', 'waiter', '+8801866710102', false, true),
  ('e1100000-0000-0000-0000-0000000000b1', 'e1e1e1e1-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-0000000000b1', 'QR Other', 'manager', null, true, false);
-- Starter, as part 8's preset sets it: the branding line may not be removed.
update public.restaurants set plan = 'starter', qr_branding_removable = false
  where id = 'e1e1e1e1-0000-0000-0000-000000000001';

select ok(has_column_privilege('authenticated', 'public.restaurants', 'qr_style', 'SELECT'),
  'staff may read restaurants.qr_style');
select ok(not has_column_privilege('authenticated', 'public.restaurants', 'qr_style', 'UPDATE'),
  'staff may not write qr_style directly');
select ok(not has_column_privilege('anon', 'public.restaurants', 'qr_style', 'SELECT'),
  'guests never read qr_style');

set local role authenticated;
set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select lives_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  '{"v": 1, "dots": "rounded", "hidePoweredBy": false}'::jsonb) $$, 'a manager saves a design');
select is((select qr_style ->> 'dots' from public.restaurants where id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  'rounded', 'the manager reads the saved design');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  '{"v": 1, "hidePoweredBy": true}'::jsonb) $$, '42501', 'branding_locked',
  'on Starter, removing Powered by Servdeck is refused');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', '[1, 2]'::jsonb) $$,
  '22023', 'invalid_style', 'a design must be an object');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  jsonb_build_object('v', 1, 'lines', jsonb_build_array(repeat('x', 5000)))) $$, '23514', null,
  'a design over 4096 bytes is refused');
select throws_ok($$ update public.restaurants set qr_style = '{}'::jsonb
  where id = 'e1e1e1e1-0000-0000-0000-000000000001' $$, '42501', null, 'a direct update is refused');
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000002', '{"v": 1}'::jsonb) $$,
  '42501', 'not_allowed', 'a manager cannot save another restaurant''s design');

set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a2", "role": "authenticated"}';
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', '{"v": 1}'::jsonb) $$,
  '42501', 'not_allowed', 'a waiter cannot save the design');
select is((select qr_style ->> 'dots' from public.restaurants where id = 'e1e1e1e1-0000-0000-0000-000000000001'),
  'rounded', 'a waiter reads the design (cards print the same for everyone)');
reset role;

-- Standard (or an admin's per-restaurant switch): removal allowed.
update public.restaurants set plan = 'standard', qr_branding_removable = true
  where id = 'e1e1e1e1-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select lives_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001',
  '{"v": 1, "hidePoweredBy": true}'::jsonb) $$, 'when allowed, the branding line can be removed');
select lives_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', null) $$,
  'reset to the Servdeck default');
select is((select qr_style from public.restaurants where id = 'e1e1e1e1-0000-0000-0000-000000000001'), null,
  'reset clears the design');
reset role;

update public.restaurants set status = 'suspended' where id = 'e1e1e1e1-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub": "e1000000-0000-0000-0000-0000000000a1", "role": "authenticated"}';
select throws_ok($$ select public.save_qr_style('e1e1e1e1-0000-0000-0000-000000000001', '{"v": 1}'::jsonb) $$,
  '42501', 'restaurant_inactive', 'a suspended restaurant cannot save');
reset role;

select * from finish();
rollback;
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm run test:db 2>&1 | grep -A3 "qr_style.test"`
Expected: FAIL (`column "qr_style" … does not exist` / `function public.save_qr_style … does not exist`).

- [ ] **Step 3: Write the migration**

`supabase/migrations/20261207000100_qr_style.sql`:

```sql
-- Part 10: QR code styles and card text. One design per restaurant, checked in the app by src/lib/qr/style.ts
-- (null = the Servdeck default). Managers save it only through save_qr_style, which keeps "Powered by Servdeck"
-- unless part 8's qr_branding_removable allows removing it. Guests never read it: anon gets no column grant.

alter table public.restaurants
  add column qr_style jsonb,
  add constraint restaurants_qr_style_shape check (
    qr_style is null or (jsonb_typeof(qr_style) = 'object' and octet_length(qr_style::text) <= 4096)
  );

-- Restaurant SELECT for staff is column-level (20261130000110). No UPDATE grant: writes go through the RPC below.
grant select (qr_style) on public.restaurants to authenticated;

create or replace function public.save_qr_style(p_restaurant_id uuid, p_style jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_removable boolean;
begin
  perform public.acting_staff_id(p_restaurant_id, array['manager']::public.staff_role[]);
  if p_style is not null and jsonb_typeof(p_style) <> 'object' then
    raise exception 'invalid_style' using errcode = '22023';
  end if;
  select r.qr_branding_removable into v_removable from public.restaurants r where r.id = p_restaurant_id;
  if p_style is not null and p_style -> 'hidePoweredBy' = 'true'::jsonb and not coalesce(v_removable, false) then
    raise exception 'branding_locked' using errcode = '42501';
  end if;
  update public.restaurants set qr_style = p_style where id = p_restaurant_id;
end
$$;
revoke execute on function public.save_qr_style(uuid, jsonb) from public, anon;
grant execute on function public.save_qr_style(uuid, jsonb) to authenticated;
```

- [ ] **Step 4: Apply, regenerate types, run the database tests**

Run:
```bash
npm run db:push && npm run db:types && npx prettier --write src/lib/supabase/database.types.ts
npm run test:db 2>&1 | tail -3
npx tsc --noEmit -p . && npx vitest run
```
Expected: `RESULT: PASS` (qr_style.test 16 ok), no `tsc` output, unit baseline + Tasks 1–2 passing. `grep -n "save_qr_style\|qr_style" src/lib/supabase/database.types.ts` shows the column and the function.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261207000100_qr_style.sql supabase/tests/qr_style.test.sql src/lib/supabase/database.types.ts && git commit -m "feat: restaurants.qr_style, saved by managers through save_qr_style (branding line kept unless allowed)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- supabase/migrations/20261207000100_qr_style.sql supabase/tests/qr_style.test.sql src/lib/supabase/database.types.ts
```

---

### Task 4: Staff texts, settings loader and save actions

**Files:**
- Create: `src/lib/qr/card-input.ts`, `src/lib/qr/settings-server.ts`, `src/app/app/tables/qr/actions.ts`, `tests/unit/qr-actions.test.ts`
- Modify: `src/lib/i18n/staff/en/tables.ts`, `src/lib/i18n/staff/bn/tables.ts`, `src/lib/i18n/staff/messages.ts`, `tests/unit/staff-messages.test.ts` (add `'src/lib/qr/style.ts'` to `SOURCES`)

**Interfaces:**
- Consumes: Task 1 (`qrStyleSchema`, `parseQrStyle`, `QR_STYLE_ERRORS`), Task 2 (`CardInput`), Task 3 (`save_qr_style`, `qr_style`), part 8's `qr_branding_removable`, part 3's `takeaway_qr_code`.
- Produces:
  - `cardInput(args: { url: string; label: string; restaurantName: string; logoHref: string | null; lang: Lang }): CardInput`, `type CounterQr = { url: string; label: string }`
  - `type QrSettings = { style: QrStyle; brandingRemovable: boolean; logoPath: string | null; restaurantName: string; counterCode: string | null }` (`counterCode` is part 3's `takeaway_qr_code`, used in Task 8), `loadQrSettings(restaurantId: string): Promise<QrSettings>`, `logoDataUri(logoPath: string | null): Promise<string | null>`
  - server actions `saveQrStyle(_prev: FormState, form: FormData): Promise<FormState>` (reads the JSON in the `style` field) and `resetQrStyle(_prev: FormState, form: FormData): Promise<FormState>`; messages `'QR design saved'`, `'QR design reset to the Servdeck default'`, `QR_STYLE_ERRORS.branding` for `branding_locked`, `'This design is too large to save'` for 23514
  - dictionary `t.tables.qr.*` (keys listed in Step 3), `t.tables.qrDesign`

- [ ] **Step 1: Write the failing tests**

`tests/unit/qr-actions.test.ts`:

```ts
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
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/qr-actions.test.ts`
Expected: FAIL: cannot find module `@/app/app/tables/qr/actions`.

- [ ] **Step 3: Add the staff texts**

In `src/lib/i18n/staff/en/tables.ts`, add after `printQr: 'Print QR codes',`:

```ts
  qrDesign: 'QR design',
```

and before the closing `}` (after `cardPoweredBy`):

```ts
  // The QR designer, the print view's layouts and the downloads (part 10).
  qr: {
    eyebrow: 'Setup · Tables',
    title: 'QR design',
    description: 'Choose how your QR codes and cards look. The design applies to every table and the takeaway QR.',
    preview: 'Preview',
    cardFor: (label: string) => `Card for ${label}`,
    sampleNote: 'The preview shows your first table.',
    sectionTemplate: 'Card template',
    templates: { classic: 'Classic', tent: 'Tent', sticker: 'Sticker', minimal: 'Minimal', banner: 'Banner' },
    templateHints: {
      classic: 'Logo, name, table, code, headline and link.',
      tent: 'Folds into a standing table tent, the same face on both sides.',
      sticker: 'A round or square sticker.',
      minimal: 'The code and the table label only.',
      banner: 'A coloured band at the top with the headline.',
    },
    stickerShape: 'Sticker shape',
    shapes: { round: 'Round', square: 'Square' },
    sectionCode: 'Code style',
    dots: 'Dots',
    dotStyles: { square: 'Square', rounded: 'Rounded', dots: 'Round dots', joined: 'Joined' },
    eyes: 'Corner eyes',
    eyeStyles: { square: 'Square', rounded: 'Rounded', round: 'Round' },
    codeLogo: 'Logo in the middle of the code',
    codeLogoNeedsLogo: 'Upload a logo in Settings to use it here.',
    sectionColours: 'Colours',
    palettes: { classic: 'Classic', emerald: 'Emerald', navy: 'Navy', berry: 'Berry', cocoa: 'Cocoa' },
    paletteAria: (name: string) => `Use the ${name} colours`,
    dotColor: 'Dots colour',
    eyeColor: 'Eyes colour',
    background: 'Background',
    accent: 'Band colour',
    sectionText: 'Card text',
    headline: 'Headline',
    headlineModes: { default: 'Scan to order', custom: 'My own headline', none: 'No headline' },
    headlineLang: 'Language',
    headlineLangs: { both: 'English and Bangla', en: 'English', bn: 'Bangla' },
    headlineText: 'Headline text',
    ownLine: (n: number) => `Your text, line ${n}`,
    ownLineHint: 'Up to 80 characters each, printed as you type them, e.g. "Wi-Fi: Cafe-Guest".',
    show: 'Show on the card',
    showName: 'Restaurant name',
    showLogo: 'Logo',
    showLabel: 'Table label',
    showLink: 'Link',
    removePoweredBy: 'Remove "Powered by Servdeck"',
    poweredByLocked: 'Your plan keeps this line. Standard, Pro and Custom plans can remove it.',
    save: 'Save design',
    saving: 'Saving…',
    reset: 'Reset to Servdeck default',
    confirmReset: 'Go back to the Servdeck default design? Your colours and card text will be cleared.',
    print: 'Print cards',
    layout: 'Layout',
    layouts: {
      'a4-1': '1 per A4 page',
      'a4-2': '2 per A4 page',
      'a4-4': '4 per A4 page',
      'a4-6': '6 per A4 page',
      'sticker-50': 'Stickers 50 mm',
      'sticker-70': 'Stickers 70 mm',
      'sticker-90': 'Stickers 90 mm',
    },
    pageN: (n: number) => `Page ${n}`,
    downloadPng: 'Download PNG',
    downloadSvg: 'Download SVG',
    downloadAria: (kind: string, label: string) => `Download ${kind} for ${label}`,
    preparing: 'Preparing…',
    // The counter (takeaway) QR's card label: printed in English, like table labels.
    counterLabel: 'Takeaway',
  },
```

In `src/lib/i18n/staff/bn/tables.ts`, add after `printQr: 'QR কোড প্রিন্ট করুন',`:

```ts
  qrDesign: 'QR ডিজাইন',
```

and after `cardPoweredBy`:

```ts
  qr: {
    eyebrow: 'সেটআপ · টেবিল',
    title: 'QR ডিজাইন',
    description: 'আপনার QR কোড আর কার্ড দেখতে কেমন হবে তা বেছে নিন। ডিজাইনটি সব টেবিল আর টেকঅ্যাওয়ে QR-এ লাগবে।',
    preview: 'প্রিভিউ',
    cardFor: (label) => `${label}-এর কার্ড`,
    sampleNote: 'প্রিভিউতে আপনার প্রথম টেবিল দেখানো হচ্ছে।',
    sectionTemplate: 'কার্ডের ধরন',
    templates: { classic: 'ক্লাসিক', tent: 'টেন্ট', sticker: 'স্টিকার', minimal: 'মিনিমাল', banner: 'ব্যানার' },
    templateHints: {
      classic: 'লোগো, নাম, টেবিল, কোড, শিরোনাম আর লিংক।',
      tent: 'ভাঁজ করে টেবিলে দাঁড় করানো যায়, দুই পাশে একই দিক।',
      sticker: 'গোল বা চৌকো স্টিকার।',
      minimal: 'শুধু কোড আর টেবিলের নাম।',
      banner: 'উপরে রঙিন পট্টিতে শিরোনাম।',
    },
    stickerShape: 'স্টিকারের আকার',
    shapes: { round: 'গোল', square: 'চৌকো' },
    sectionCode: 'কোডের ধরন',
    dots: 'ডট',
    dotStyles: { square: 'চৌকো', rounded: 'গোল কোণা', dots: 'গোল ডট', joined: 'জোড়া লাগানো' },
    eyes: 'কোণার চোখ',
    eyeStyles: { square: 'চৌকো', rounded: 'গোল কোণা', round: 'গোল' },
    codeLogo: 'কোডের মাঝখানে লোগো',
    codeLogoNeedsLogo: 'এখানে ব্যবহার করতে সেটিংসে একটি লোগো আপলোড করুন।',
    sectionColours: 'রং',
    palettes: { classic: 'ক্লাসিক', emerald: 'পান্না', navy: 'নেভি', berry: 'বেরি', cocoa: 'কোকো' },
    paletteAria: (name) => `${name} রং ব্যবহার করুন`,
    dotColor: 'ডটের রং',
    eyeColor: 'চোখের রং',
    background: 'পটভূমি',
    accent: 'পট্টির রং',
    sectionText: 'কার্ডের লেখা',
    headline: 'শিরোনাম',
    headlineModes: { default: 'অর্ডার করতে স্ক্যান করুন', custom: 'নিজের শিরোনাম', none: 'শিরোনাম নেই' },
    headlineLang: 'ভাষা',
    headlineLangs: { both: 'ইংরেজি ও বাংলা', en: 'ইংরেজি', bn: 'বাংলা' },
    headlineText: 'শিরোনামের লেখা',
    ownLine: (n) => `আপনার লেখা, লাইন ${n}`,
    ownLineHint: 'প্রতিটি সর্বোচ্চ 80 অক্ষর, যেমন লিখবেন তেমনই প্রিন্ট হবে, যেমন "Wi-Fi: Cafe-Guest"।',
    show: 'কার্ডে দেখান',
    showName: 'রেস্টুরেন্টের নাম',
    showLogo: 'লোগো',
    showLabel: 'টেবিলের নাম',
    showLink: 'লিংক',
    removePoweredBy: '"Powered by Servdeck" সরান',
    poweredByLocked: 'আপনার প্ল্যানে এই লাইনটি থাকে। Standard, Pro আর Custom প্ল্যানে এটি সরানো যায়।',
    save: 'ডিজাইন সেভ করুন',
    saving: 'সেভ হচ্ছে…',
    reset: 'Servdeck-এর আগের ডিজাইনে ফিরুন',
    confirmReset: 'Servdeck-এর আগের ডিজাইনে ফিরবেন? আপনার রং আর কার্ডের লেখা মুছে যাবে।',
    print: 'কার্ড প্রিন্ট করুন',
    layout: 'সাজানো',
    layouts: {
      'a4-1': 'A4 পাতায় 1টি',
      'a4-2': 'A4 পাতায় 2টি',
      'a4-4': 'A4 পাতায় 4টি',
      'a4-6': 'A4 পাতায় 6টি',
      'sticker-50': 'স্টিকার 50 mm',
      'sticker-70': 'স্টিকার 70 mm',
      'sticker-90': 'স্টিকার 90 mm',
    },
    pageN: (n) => `পাতা ${n}`,
    downloadPng: 'PNG ডাউনলোড করুন',
    downloadSvg: 'SVG ডাউনলোড করুন',
    downloadAria: (kind, label) => `${label}-এর ${kind} ডাউনলোড করুন`,
    preparing: 'তৈরি হচ্ছে…',
    counterLabel: 'টেকঅ্যাওয়ে',
  },
```

In `src/lib/i18n/staff/messages.ts`, add a group to `BN` right after `'Table not found': 'টেবিল খুঁজে পাওয়া যায়নি',`:

```ts
  // QR design (part 10)
  'QR design saved': 'QR ডিজাইন সেভ হয়েছে',
  'QR design reset to the Servdeck default': 'QR ডিজাইন Servdeck-এর আগের ডিজাইনে ফিরেছে',
  'This design is too large to save': 'ডিজাইনটি সেভ করার জন্য অনেক বড়',
  'Enter colours like #1A2B3C': 'রং লিখুন এভাবে: #1A2B3C',
  'Phones may not read this code; choose a darker colour': 'ফোন এই কোড পড়তে না-ও পারে; আরও গাঢ় রং বেছে নিন',
  'Choose a white or light background': 'সাদা বা হালকা পটভূমি বেছে নিন',
  'Keep the headline under 60 characters': 'শিরোনাম 60 অক্ষরের মধ্যে রাখুন',
  'Enter a headline or choose another option': 'একটি শিরোনাম লিখুন অথবা অন্য অপশন বেছে নিন',
  'Keep each line under 80 characters': 'প্রতিটি লাইন 80 অক্ষরের মধ্যে রাখুন',
  'Your plan keeps “Powered by Servdeck” on the cards': 'আপনার প্ল্যানে কার্ডে “Powered by Servdeck” থাকে',
```

In `tests/unit/staff-messages.test.ts`, add `'src/lib/qr/style.ts',` to `SOURCES` after `'src/lib/tables.ts',`.

- [ ] **Step 4: Write the card input builder and the server loader**

`src/lib/qr/card-input.ts`:

```ts
import type { Lang } from '@/lib/i18n'
import { staffText } from '@/lib/i18n/staff'
import type { CardInput } from './card'

/** Part 3's counter (takeaway) QR, as the card needs it. */
export type CounterQr = { url: string; label: string }

/**
 * A card's input for the staff side (print view, designer, downloads). The default headline is printed in both
 * languages whatever the staff language is (guests read it); accessible names follow the staff language.
 */
export function cardInput(args: {
  url: string
  label: string
  restaurantName: string
  logoHref: string | null
  lang: Lang
}): CardInput {
  const t = staffText(args.lang)
  return {
    url: args.url,
    label: args.label,
    restaurantName: args.restaurantName,
    logoHref: args.logoHref,
    text: {
      scanEn: staffText('en').tables.cardScan,
      scanBn: staffText('bn').tables.cardScan,
      poweredBy: staffText('en').tables.cardPoweredBy,
    },
    a11y: { card: t.tables.qr.cardFor(args.label), qr: t.tables.qrFor(args.label), logo: t.common.logoAlt(args.restaurantName) },
  }
}
```

`src/lib/qr/settings-server.ts`:

```ts
import 'server-only'
import sharp from 'sharp'
import { publicImageUrl } from '@/lib/images'
import { createClient } from '@/lib/supabase/server'
import { parseQrStyle, type QrStyle } from './style'

export type QrSettings = {
  style: QrStyle
  brandingRemovable: boolean
  logoPath: string | null
  restaurantName: string
  /** Part 3's counter (takeaway) QR code, served on /t/<code> like a table's. */
  counterCode: string | null
}

/**
 * The restaurant's QR design, read as the signed-in staff member (column grants: qr_style from part 10,
 * qr_branding_removable from part 8, takeaway_qr_code from part 3). Callers authorize with requireStaff() first and pass staff.restaurantId.
 */
export async function loadQrSettings(restaurantId: string): Promise<QrSettings> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('restaurants')
    .select('name, logo_path, qr_style, qr_branding_removable, takeaway_qr_code')
    .eq('id', restaurantId)
    .single()
  if (error) throw error
  return {
    style: parseQrStyle(data.qr_style),
    brandingRemovable: data.qr_branding_removable === true,
    logoPath: data.logo_path,
    restaurantName: data.name,
    counterCode: data.takeaway_qr_code ?? null,
  }
}

/**
 * The logo as a 256 px PNG data: URI for downloaded cards: an SVG drawn as an image (the PNG export) loads no
 * outside files, and a downloaded SVG should stand alone. null when there is no logo or it cannot be read.
 */
export async function logoDataUri(logoPath: string | null): Promise<string | null> {
  if (!logoPath) return null
  try {
    const response = await fetch(publicImageUrl(logoPath))
    if (!response.ok) return null
    const png = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()
    return `data:image/png;base64,${png.toString('base64')}`
  } catch (error) {
    console.error('logo for QR card failed', (error as Error).message)
    return null
  }
}
```

- [ ] **Step 5: Write the actions**

`src/app/app/tables/qr/actions.ts`:

```ts
'use server'

import { revalidatePath } from 'next/cache'
import { fail } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { firstIssue, type FormState } from '@/lib/forms'
import { QR_STYLE_ERRORS, qrStyleSchema } from '@/lib/qr/style'
import { createClient } from '@/lib/supabase/server'

function saveError(error: { code?: string; message: string }): string {
  if (error.message === 'branding_locked') return QR_STYLE_ERRORS.branding
  if (error.code === '23514') return 'This design is too large to save'
  return fail('save qr style', error)
}

/** Saves the designer's style (the JSON in the form's `style` field). The database re-checks managers and branding. */
export async function saveQrStyle(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  let value: unknown
  try {
    value = JSON.parse(String(form.get('style') ?? ''))
  } catch {
    return { error: 'Invalid input' }
  }
  const parsed = qrStyleSchema.safeParse(value)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase.rpc('save_qr_style', { p_restaurant_id: staff.restaurantId, p_style: parsed.data })
  if (error) return { error: saveError(error) }
  revalidatePath('/app/tables', 'layout')
  return { message: 'QR design saved' }
}

export async function resetQrStyle(): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { error } = await supabase.rpc('save_qr_style', { p_restaurant_id: staff.restaurantId, p_style: null })
  if (error) return { error: saveError(error) }
  revalidatePath('/app/tables', 'layout')
  return { message: 'QR design reset to the Servdeck default' }
}
```

- [ ] **Step 6: Run the tests**

Run: `npx vitest run tests/unit/qr-actions.test.ts tests/unit/staff-messages.test.ts && npx tsc --noEmit -p . && npx eslint src/lib/qr src/app/app/tables/qr src/lib/i18n/staff tests/unit/qr-actions.test.ts`
Expected: PASS (qr-actions 7, and staff-messages now also checks the seven `QR_STYLE_ERRORS` and the action messages); no `tsc`/`eslint` output. `tsc` proves the Bangla `tables` object has every new key.

- [ ] **Step 7: Commit**

```bash
git add src/lib/qr/card-input.ts src/lib/qr/settings-server.ts src/app/app/tables/qr/actions.ts tests/unit/qr-actions.test.ts src/lib/i18n/staff/en/tables.ts src/lib/i18n/staff/bn/tables.ts src/lib/i18n/staff/messages.ts tests/unit/staff-messages.test.ts && git commit -m "feat: save and reset the QR design (managers), with English and Bangla texts" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/qr/card-input.ts src/lib/qr/settings-server.ts src/app/app/tables/qr/actions.ts tests/unit/qr-actions.test.ts src/lib/i18n/staff/en/tables.ts src/lib/i18n/staff/bn/tables.ts src/lib/i18n/staff/messages.ts tests/unit/staff-messages.test.ts
```

---

### Task 5: The QR designer (Tables → QR design)

**Files:**
- Create: `src/app/app/tables/qr/page.tsx`, `src/app/app/tables/qr/qr-designer.tsx`, `src/app/app/tables/qr/loading.tsx`
- Modify: `tests/unit/staff-no-english.test.ts` (add the three files to `GUARDED`)

**Interfaces:**
- Consumes: Task 1 (`QrStyle`, constants, `PALETTES`, `qrStyleProblem`, `showsPoweredBy`, `DEFAULT_QR_STYLE`), Task 2 (`renderCard`, `CardInput`), Task 4 (`saveQrStyle`, `resetQrStyle`, `loadQrSettings`, `cardInput`, `t.tables.qr.*`); `requireStaff`, `staffText`, `requestSiteUrl`, `tableUrl`, `sortByLabel`, `publicImageUrl`, `PageHeader`, `FormMessage`, `ConfirmSubmit`, `StaffLoadingShell`.
- Produces: route `/app/tables/qr`; accessible names the e2e test uses: radio groups (fieldsets) "Card template", "Dots", "Corner eyes", "Headline", "Language", "Sticker shape"; fields "Headline text", "Your text, line 1", "Your text, line 2", "Dots colour", "Eyes colour", "Background", "Band colour"; checkboxes "Restaurant name", "Logo", "Table label", "Link", "Logo in the middle of the code", `Remove "Powered by Servdeck"`; buttons "Save design", "Reset to Servdeck default"; link "Print cards"; region "Preview" containing the card group "Card for <label>".

- [ ] **Step 1: Write the page**

`src/app/app/tables/qr/page.tsx`:

```tsx
import Link from 'next/link'
import { PageHeader } from '@/components/page-header'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { publicImageUrl } from '@/lib/images'
import { cardInput } from '@/lib/qr/card-input'
import { loadQrSettings } from '@/lib/qr/settings-server'
import { tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { QrDesigner } from './qr-designer'

/** Placeholder code for the preview when the restaurant has no table yet (32 characters, like real codes). */
const SAMPLE_CODE = '0123456789abcdef0123456789abcdef'

export default async function QrDesignPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const supabase = await createClient()
  const [settings, base, tables] = await Promise.all([
    loadQrSettings(staff.restaurantId),
    requestSiteUrl(),
    supabase.from('tables').select('label, qr_code').eq('restaurant_id', staff.restaurantId).eq('active', true),
  ])
  if (tables.error) throw tables.error
  const first = sortByLabel(tables.data)[0]
  const logoHref = settings.logoPath ? publicImageUrl(settings.logoPath) : null
  const sample = cardInput({
    url: tableUrl(first?.qr_code ?? SAMPLE_CODE, base),
    label: first?.label ?? 'T1',
    restaurantName: settings.restaurantName,
    logoHref,
    lang: staff.lang,
  })

  return (
    <section className="max-w-6xl space-y-6">
      <PageHeader
        eyebrow={t.tables.qr.eyebrow}
        title={t.tables.qr.title}
        description={t.tables.qr.description}
        actions={
          <>
            <Link href="/app/tables" className="btn-secondary min-h-10">{t.tables.backToTables}</Link>
            <Link href="/app/tables/print" className="btn-secondary min-h-10">{t.tables.qr.print}</Link>
          </>
        }
      />
      <QrDesigner initial={settings.style} removable={settings.brandingRemovable} sample={sample} hasLogo={logoHref !== null} />
    </section>
  )
}
```

`src/app/app/tables/qr/loading.tsx`:

```tsx
import { Bone } from '@/components/skeleton'
import { StaffLoadingShell } from '@/components/staff-loading-shell'

export default function QrDesignLoading() {
  return (
    <StaffLoadingShell className="max-w-6xl space-y-6">
      <div className="space-y-2">
        <Bone className="h-3.5 w-24" />
        <Bone className="h-8 w-36" />
        <Bone className="h-4 w-80" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="card space-y-4 p-5">
          {[0, 1, 2, 3, 4].map((row) => (
            <Bone key={row} className="h-16 w-full rounded-lg" />
          ))}
        </div>
        <Bone className="h-[30rem] w-full rounded-lg" />
      </div>
    </StaffLoadingShell>
  )
}
```

- [ ] **Step 2: Write the designer**

`src/app/app/tables/qr/qr-designer.tsx`:

```tsx
'use client'

import { useActionState, useMemo, useState, type ReactNode } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useMessage, useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'
import { renderCard, type CardInput } from '@/lib/qr/card'
import {
  CARD_TEMPLATES,
  DEFAULT_QR_STYLE,
  DOT_STYLES,
  EYE_STYLES,
  HEADLINE_LANGS,
  HEADLINE_MODES,
  MAX_HEADLINE,
  MAX_OWN_LINE,
  PALETTES,
  PALETTE_IDS,
  STICKER_SHAPES,
  qrStyleProblem,
  showsPoweredBy,
  type QrStyle,
} from '@/lib/qr/style'
import { resetQrStyle, saveQrStyle } from './actions'

/**
 * The QR designer: a form beside a live preview of one card. The preview is the same SVG the print view and the
 * downloads draw. The style travels to the server as JSON in a hidden field; the server validates it again and the
 * database keeps "Powered by Servdeck" unless the plan allows removing it.
 */
export function QrDesigner({
  initial,
  removable,
  sample,
  hasLogo,
}: {
  initial: QrStyle
  removable: boolean
  sample: CardInput
  hasLogo: boolean
}) {
  const t = useT()
  const q = t.tables.qr
  const message = useMessage()
  const [style, setStyle] = useState<QrStyle>(initial)
  const [saveState, saveAction, saving] = useActionState<FormState, FormData>(saveQrStyle, {})
  const [resetState, resetAction, resetting] = useActionState<FormState, FormData>(async () => {
    const result = await resetQrStyle()
    if (!result.error) setStyle(DEFAULT_QR_STYLE)
    return result
  }, {})
  const set = <K extends keyof QrStyle>(key: K, value: QrStyle[K]) => setStyle((current) => ({ ...current, [key]: value }))
  const problem = qrStyleProblem(style)
  const preview = useMemo(() => renderCard(sample, style, showsPoweredBy(style, removable)).svg, [sample, style, removable])
  const lines = [style.lines[0] ?? '', style.lines[1] ?? '']
  const setLine = (index: number, value: string) => set('lines', lines.map((line, i) => (i === index ? value : line)))

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-6">
        <form action={saveAction} className="card space-y-6 p-5">
          <input type="hidden" name="style" value={JSON.stringify(style)} />

          <Section title={q.sectionTemplate}>
            <Choice legend={q.sectionTemplate} name="template" options={CARD_TEMPLATES} labels={q.templates} value={style.template} onChange={(v) => set('template', v)} hideLegend />
            <p className="text-sm text-neutral-600">{q.templateHints[style.template]}</p>
            {style.template === 'sticker' && (
              <Choice legend={q.stickerShape} name="stickerShape" options={STICKER_SHAPES} labels={q.shapes} value={style.stickerShape} onChange={(v) => set('stickerShape', v)} />
            )}
          </Section>

          <Section title={q.sectionCode}>
            <Choice legend={q.dots} name="dots" options={DOT_STYLES} labels={q.dotStyles} value={style.dots} onChange={(v) => set('dots', v)} />
            <Choice legend={q.eyes} name="eyes" options={EYE_STYLES} labels={q.eyeStyles} value={style.eyes} onChange={(v) => set('eyes', v)} />
            <Toggle label={q.codeLogo} checked={style.codeLogo && hasLogo} disabled={!hasLogo} onChange={(v) => set('codeLogo', v)} hint={hasLogo ? undefined : q.codeLogoNeedsLogo} />
          </Section>

          <Section title={q.sectionColours}>
            <div className="flex flex-wrap gap-2">
              {PALETTE_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-label={q.paletteAria(q.palettes[id])}
                  onClick={() => setStyle((current) => ({ ...current, ...PALETTES[id] }))}
                  className="flex min-h-10 items-center gap-2 rounded-md border border-line px-3 text-sm hover:bg-mist"
                >
                  <span aria-hidden className="flex">
                    {[PALETTES[id].dotColor, PALETTES[id].eyeColor, PALETTES[id].background, PALETTES[id].accent].map((colour, i) => (
                      <span key={i} className="h-4 w-4 border border-line first:rounded-l last:rounded-r" style={{ background: colour }} />
                    ))}
                  </span>
                  {q.palettes[id]}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Colour label={q.dotColor} value={style.dotColor} onChange={(v) => set('dotColor', v)} />
              <Colour label={q.eyeColor} value={style.eyeColor} onChange={(v) => set('eyeColor', v)} />
              <Colour label={q.background} value={style.background} onChange={(v) => set('background', v)} />
              <Colour label={q.accent} value={style.accent} onChange={(v) => set('accent', v)} />
            </div>
          </Section>

          <Section title={q.sectionText}>
            <Choice legend={q.headline} name="headlineMode" options={HEADLINE_MODES} labels={q.headlineModes} value={style.headlineMode} onChange={(v) => set('headlineMode', v)} />
            {style.headlineMode === 'default' && (
              <Choice legend={q.headlineLang} name="headlineLang" options={HEADLINE_LANGS} labels={q.headlineLangs} value={style.headlineLang} onChange={(v) => set('headlineLang', v)} />
            )}
            {style.headlineMode === 'custom' && (
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-neutral-700">{q.headlineText}</span>
                <input className="input" maxLength={MAX_HEADLINE} value={style.headlineText} onChange={(e) => set('headlineText', e.target.value)} />
              </label>
            )}
            {lines.map((line, index) => (
              <label key={index} className="block">
                <span className="mb-1.5 block text-sm font-medium text-neutral-700">{q.ownLine(index + 1)}</span>
                <input className="input" maxLength={MAX_OWN_LINE} value={line} onChange={(e) => setLine(index, e.target.value)} />
              </label>
            ))}
            <p className="text-sm text-neutral-600">{q.ownLineHint}</p>
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-medium text-neutral-700">{q.show}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <Toggle label={q.showName} checked={style.showName} onChange={(v) => set('showName', v)} />
                <Toggle label={q.showLogo} checked={style.showLogo} onChange={(v) => set('showLogo', v)} />
                <Toggle label={q.showLabel} checked={style.showLabel} onChange={(v) => set('showLabel', v)} />
                <Toggle label={q.showLink} checked={style.showLink} onChange={(v) => set('showLink', v)} />
              </div>
            </fieldset>
            <Toggle
              label={q.removePoweredBy}
              checked={removable && style.hidePoweredBy}
              disabled={!removable}
              onChange={(v) => set('hidePoweredBy', v)}
              hint={removable ? undefined : q.poweredByLocked}
            />
          </Section>

          {problem && (
            <p role="alert" className="text-sm font-medium text-red-700">
              {message(problem)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-action" disabled={saving || problem !== null}>
              {saving ? q.saving : q.save}
            </button>
            <FormMessage state={saveState} />
          </div>
        </form>

        <form action={resetAction} className="flex flex-wrap items-center gap-3">
          <ConfirmSubmit message={q.confirmReset} disabled={resetting} className="btn-secondary min-h-10">
            {q.reset}
          </ConfirmSubmit>
          <FormMessage state={resetState} />
        </form>
      </div>

      <section aria-label={q.preview} className="card space-y-3 p-5 lg:sticky lg:top-6">
        <h2 className="text-sm font-semibold text-ink">{q.preview}</h2>
        <div
          className="mx-auto max-w-[20rem] [&>svg]:h-auto [&>svg]:w-full [&_text]:[font-family:var(--font-inter),var(--font-bengali),system-ui,sans-serif]"
          dangerouslySetInnerHTML={{ __html: preview }}
        />
        <p className="text-xs text-neutral-600">{q.sampleNote}</p>
      </section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-b border-line pb-6 last-of-type:border-0 last-of-type:pb-0">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  )
}

function Choice<T extends string>({
  legend,
  name,
  options,
  labels,
  value,
  onChange,
  hideLegend = false,
}: {
  legend: string
  name: string
  options: readonly T[]
  labels: Record<T, string>
  value: T
  onChange: (value: T) => void
  hideLegend?: boolean
}) {
  return (
    <fieldset>
      <legend className={hideLegend ? 'sr-only' : 'mb-1.5 text-sm font-medium text-neutral-700'}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-sm has-[:checked]:border-brand has-[:checked]:bg-brand-tint"
          >
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
            {labels[option]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
  hint,
}: {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  hint?: string
}) {
  return (
    <div>
      <label className={`flex items-center gap-2 text-sm ${disabled ? 'text-neutral-500' : 'text-ink'}`}>
        <input type="checkbox" className="h-4 w-4" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      {hint && <p className="ml-6 text-xs text-neutral-600">{hint}</p>}
    </div>
  )
}

function Colour({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center gap-3 text-sm text-ink">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-14 cursor-pointer rounded-md border border-line bg-white p-1" />
      {label}
    </label>
  )
}
```

- [ ] **Step 3: Guard the new files**

In `tests/unit/staff-no-english.test.ts`, add after `'src/app/app/tables/print/print-button.tsx',`:

```ts
  'src/app/app/tables/qr/page.tsx',
  'src/app/app/tables/qr/loading.tsx',
  'src/app/app/tables/qr/qr-designer.tsx',
```

- [ ] **Step 4: Run the checks and look at it**

Run: `npx vitest run tests/unit/staff-no-english.test.ts && npx tsc --noEmit -p . && npx eslint src/app/app/tables/qr`
Expected: PASS, no output.

Then open `http://localhost:3000/app/tables/qr` as a manager (the running dev server): change the template, dots and colours and watch the preview follow; pick `#cccccc` for dots: the red alert "Phones may not read this code; choose a darker colour" shows and **Save design** is disabled; switch the staff language to Bangla and check every label is Bangla while the card still shows both "Scan to order" and "অর্ডার করতে স্ক্যান করুন".

- [ ] **Step 5: Commit**

```bash
git add src/app/app/tables/qr/page.tsx src/app/app/tables/qr/qr-designer.tsx src/app/app/tables/qr/loading.tsx tests/unit/staff-no-english.test.ts && git commit -m "feat: QR designer with live card preview (templates, dots, eyes, colours, logo, card text)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/app/app/tables/qr/page.tsx src/app/app/tables/qr/qr-designer.tsx src/app/app/tables/qr/loading.tsx tests/unit/staff-no-english.test.ts
```

---

### Task 6: Styled codes on Tables and the print view with layouts

**Files:**
- Modify: `src/app/app/tables/page.tsx`, `src/app/app/tables/print/page.tsx`, `src/app/app/tables/print/print-button.tsx`, `src/lib/app/cached-setup.ts`, `src/lib/site-server.ts`

**Interfaces:**
- Consumes: Tasks 1–4 (`renderQr`, `renderCard`, `layoutGrid`, `paginate`, `parseLayout`, `PRINT_LAYOUTS`, `PAGE_RULE`, `loadQrSettings`, `cardInput`, `showsPoweredBy`); `tableUrl` from `src/lib/site.ts`.
- Produces:
  - `loadCachedTables(restaurantId: string): Promise<{ id: string; label: string; qr_code: string; active: boolean }[]>` (replaces `loadCachedTablesWithQr`; the drawing is no longer cached, so a saved design shows at once)
  - `src/lib/site-server.ts` keeps only `requestSiteUrl()`; `tableQr` and the `qrcode` import are removed (no callers remain)
  - `/app/tables/print?layout=<PrintLayout>`: layout links named by `t.tables.qr.layouts[...]`, each card an `<article data-testid="qr-card">` holding the card SVG; `PrintButton` prints in the page

- [ ] **Step 1: Cache only the rows**

In `src/lib/app/cached-setup.ts`, replace the import `import { tableQr } from '@/lib/site-server'` (delete it) and replace `loadCachedTablesWithQr` with:

```ts
export const loadCachedTables = unstable_cache(
  async (restaurantId: string) => {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('tables')
      .select('id, label, qr_code, active')
      .eq('restaurant_id', restaurantId)
    if (error) throw error
    return sortByLabel(data)
  },
  ['staff-tables-rows'],
  { tags: [STAFF_TABLES_TAG], revalidate: 60 },
)
```

In `src/lib/site-server.ts`, delete `tableQr` and the imports `QRCode from 'qrcode'` and `tableUrl` (first run `grep -rn "tableQr" src`: if Part 3's `takeaway-qr-card.tsx` or the Tables page's takeaway code still calls it, keep `tableQr` exported until Task 8 Step 2 replaces that call, then delete it there), leaving:

```ts
import 'server-only'
import { headers } from 'next/headers'
import { baseUrlForRequest, siteUrl } from './site'

/** The base URL for QR codes on this request (see baseUrlForRequest). */
export async function requestSiteUrl(): Promise<string> {
  const h = await headers()
  return baseUrlForRequest(h.get('x-forwarded-host') ?? h.get('host'), h.get('x-forwarded-proto'), {
    isProduction: process.env.NODE_ENV === 'production',
    siteUrl: siteUrl(),
  })
}
```

- [ ] **Step 2: Tables page: styled thumbnails and the QR design link**

`src/app/app/tables/page.tsx` becomes:

```tsx
import Link from 'next/link'
import { PrinterIcon, QrIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { loadCachedTables } from '@/lib/app/cached-setup'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { publicImageUrl } from '@/lib/images'
import { renderQr } from '@/lib/qr/render'
import { loadQrSettings } from '@/lib/qr/settings-server'
import { tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { AddTablesAction } from './add-tables-form'
import { TableRow } from './table-row'

export default async function TablesPage() {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const [base, rows, settings] = await Promise.all([
    requestSiteUrl(),
    loadCachedTables(staff.restaurantId),
    loadQrSettings(staff.restaurantId),
  ])
  const logoHref = settings.logoPath ? publicImageUrl(settings.logoPath) : null
  // Drawn per request with the saved design (cheap: one matrix per table), so a new design shows at once.
  const tables = rows.map((table) => {
    const url = tableUrl(table.qr_code, base)
    return { ...table, qr: { url, svg: renderQr(url, settings.style, logoHref) } }
  })

  const active = tables.filter((table) => table.active).length
  return (
    <section className="max-w-5xl space-y-6">
      <PageHeader
        eyebrow={t.tables.eyebrow}
        title={t.tables.title}
        description={t.tables.description(tables.length, active)}
        actions={
          <>
            <Link href="/app/tables/qr" className="btn-secondary min-h-10">
              <QrIcon />
              {t.tables.qrDesign}
            </Link>
            {tables.length > 0 && (
              <Link href="/app/tables/print" className="btn-secondary min-h-10">
                <PrinterIcon />
                {t.tables.printQr}
              </Link>
            )}
            <AddTablesAction />
          </>
        }
      />
      {tables.length === 0 ? (
        <div className="card">
          <EmptyState icon={<QrIcon className="h-5 w-5" />} action={<AddTablesAction />}>
            {t.tables.empty}
          </EmptyState>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm max-sm:block">
            <thead className="max-sm:hidden">
              <tr className="bg-mist text-xs font-semibold uppercase tracking-wide text-neutral-600">
                <th className="px-3 py-3 sm:px-5">{t.tables.colLabel}</th>
                <th className="px-3 py-3 sm:px-5">{t.tables.colStatus}</th>
                <th className="px-3 py-3 sm:px-5">{t.tables.colQr}</th>
                <th className="px-3 py-3 text-right sm:px-5">{t.tables.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line max-sm:block">
              {tables.map((table) => (
                <TableRow key={table.id} table={table} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
```

- [ ] **Step 3: The print view**

`src/app/app/tables/print/page.tsx` becomes:

```tsx
import Link from 'next/link'
import { QrIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { publicImageUrl } from '@/lib/images'
import { renderCard } from '@/lib/qr/card'
import { cardInput } from '@/lib/qr/card-input'
import { PAGE_RULE, PRINT_LAYOUTS, layoutGrid, paginate, parseLayout } from '@/lib/qr/layouts'
import { loadQrSettings } from '@/lib/qr/settings-server'
import { showsPoweredBy } from '@/lib/qr/style'
import { tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { createClient } from '@/lib/supabase/server'
import { sortByLabel } from '@/lib/tables'
import { PrintButton } from './print-button'

/** The print view: every active table's card with the saved design, laid out on A4 or as stickers. */
export default async function PrintQrCodesPage({ searchParams }: { searchParams: Promise<{ layout?: string }> }) {
  const staff = await requireStaff(['manager'])
  const t = staffText(staff.lang)
  const layout = parseLayout((await searchParams).layout)
  const supabase = await createClient()
  const [settings, base, tables] = await Promise.all([
    loadQrSettings(staff.restaurantId),
    requestSiteUrl(),
    supabase.from('tables').select('id, label, qr_code').eq('restaurant_id', staff.restaurantId).eq('active', true),
  ])
  if (tables.error) throw tables.error

  const logoHref = settings.logoPath ? publicImageUrl(settings.logoPath) : null
  const poweredBy = showsPoweredBy(settings.style, settings.brandingRemovable)
  const cards = sortByLabel(tables.data).map((table) => ({
    id: table.id,
    ...renderCard(
      cardInput({ url: tableUrl(table.qr_code, base), label: table.label, restaurantName: settings.restaurantName, logoHref, lang: staff.lang }),
      settings.style,
      poweredBy,
    ),
  }))
  const grid = layoutGrid(layout)
  const pages = paginate(cards, layout)

  return (
    <div>
      <style>{PAGE_RULE}</style>
      <div className="mb-6 space-y-4 print:hidden">
        <PageHeader
          eyebrow={t.tables.printEyebrow}
          title={t.tables.printTitle}
          description={t.tables.printDescription}
          actions={
            <>
              <Link href="/app/tables" className="btn-secondary">{t.tables.backToTables}</Link>
              <Link href="/app/tables/qr" className="btn-secondary">{t.tables.qrDesign}</Link>
              {cards.length > 0 && <PrintButton />}
            </>
          }
        />
        <nav aria-label={t.tables.qr.layout} className="flex flex-wrap gap-2">
          {PRINT_LAYOUTS.map((option) => (
            <Link
              key={option}
              href={`/app/tables/print?layout=${option}`}
              aria-current={option === layout ? 'page' : undefined}
              className={`chip min-h-10 px-3 ${option === layout ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-700'}`}
            >
              {t.tables.qr.layouts[option]}
            </Link>
          ))}
        </nav>
      </div>
      {cards.length === 0 ? (
        <div className="card">
          <EmptyState icon={<QrIcon className="h-5 w-5" />}>
            {t.tables.noActive} <Link href="/app/tables" className="font-medium text-brand-strong underline">{t.tables.addTablesLink}</Link>
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-6 overflow-x-auto print:space-y-0 print:overflow-visible">
          {pages.map((page, index) => (
            <section
              key={index}
              aria-label={t.tables.qr.pageN(index + 1)}
              className="mx-auto bg-white shadow-sm ring-1 ring-line print:shadow-none print:ring-0 [&:not(:last-child)]:break-after-page"
              style={{
                width: '190mm',
                height: '277mm',
                display: 'grid',
                gridTemplateColumns: `repeat(${grid.cols}, ${grid.cellW}mm)`,
                gridTemplateRows: `repeat(${grid.rows}, ${grid.cellH}mm)`,
                gap: `${grid.gap}mm`,
                alignContent: 'start',
                justifyContent: 'center',
              }}
            >
              {page.map((card) => (
                <article
                  key={card.id}
                  data-testid="qr-card"
                  className="flex h-full w-full items-center justify-center overflow-hidden text-black [&>svg]:h-full [&>svg]:w-full [&_text]:[font-family:var(--font-inter),var(--font-bengali),system-ui,sans-serif]"
                  dangerouslySetInnerHTML={{ __html: card.svg }}
                />
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
```

`src/app/app/tables/print/print-button.tsx` stays a plain in-page print (`window.print()`), no change to its code. (The print view is the page being printed; the staff layout's sidebar and header are `print:hidden`, the view's own header too.)

- [ ] **Step 4: Run the checks and the existing e2e**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src && grep -rn "tableQr\|loadCachedTablesWithQr" src tests`
Expected: all pass; the grep prints nothing (or only Part 3's takeaway call, which Task 8 replaces).

Run: `caffeinate -i npx playwright test e2e/qr-print.spec.ts e2e/tables.spec.ts e2e/settings.spec.ts --workers=1`
Expected: pass. These specs read the card's texts with `getByText`, the code with `getByRole('img', { name: 'QR code for T1' }).locator('svg')`, and the logo with `getByRole('img', { name: 'Logo Cafe logo' })` inside `qr-card`; the card SVG keeps those names (`<g role="img" aria-label>`, `<image role="img" aria-label>`), so they pass unchanged. If Playwright cannot see SVG `<text>` with `getByText` in this version, change only the locator (e.g. `first.locator('text', { hasText: 'Print Cafe' })`), never the assertion.

- [ ] **Step 5: Commit**

```bash
git add src/app/app/tables/page.tsx src/app/app/tables/print/page.tsx src/lib/app/cached-setup.ts src/lib/site-server.ts && git commit -m "feat: QR codes follow the saved design; print view on A4 (1/2/4/6) or as 50/70/90 mm stickers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/app/app/tables/page.tsx src/app/app/tables/print/page.tsx src/lib/app/cached-setup.ts src/lib/site-server.ts
```

---

### Task 7: Download one card as PNG or SVG

**Files:**
- Create: `src/lib/qr/download.ts`, `src/app/app/tables/card-actions.ts`, `src/app/app/tables/card-download.tsx`, `tests/unit/qr-download.test.ts`
- Modify: `src/app/app/tables/table-row.tsx`, `tests/unit/staff-no-english.test.ts`, `tests/unit/qr-actions.test.ts`

**Interfaces:**
- Consumes: Task 2 (`renderCard`), Task 4 (`loadQrSettings`, `logoDataUri`, `cardInput`; `tests/unit/qr-actions.test.ts` already mocks `@/lib/site-server`, `@/lib/qr/settings-server` and `from('tables')` for this task), `requestSiteUrl`, `tableUrl`, `parseId`, `fail`.
- Produces:
  - `PRINT_DPI = 300`, `pngSize(widthMm, heightMm): { width: number; height: number }`, `cardFileName(label: string): string` (`qr-<label>`, any letters kept), `svgToPng(svg, widthMm, heightMm): Promise<Blob>`, `downloadSvg(svg, fileName)`, `downloadPng(svg, widthMm, heightMm, fileName): Promise<void>`
  - `type CardFile = { ok: true; svg: string; fileName: string; widthMm: number; heightMm: number } | { ok: false; error: string }`; server action `loadCardFile(tableId: string): Promise<CardFile>` (managers; `'Table not found'`); the module-private helper `cardFile(staff, url, label)` that Task 8 reuses
  - `<CardDownload tableId? label onResult load? />`: two items for a ⋯ menu, "Download PNG" / "Download SVG" (aria-labels "Download PNG for T1" / "Download SVG for T1")

- [ ] **Step 1: Write the failing tests**

`tests/unit/qr-download.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { PRINT_DPI, cardFileName, pngSize } from '@/lib/qr/download'

describe('card downloads', () => {
  it('sizes the PNG for print at 300 dpi', () => {
    expect(PRINT_DPI).toBe(300)
    expect(pngSize(90, 140)).toEqual({ width: 1063, height: 1654 })
    expect(pngSize(70, 70)).toEqual({ width: 827, height: 827 })
  })
  it('names files after the label, safely', () => {
    expect(cardFileName('T1')).toBe('qr-T1')
    expect(cardFileName('Roof 2')).toBe('qr-Roof-2')
    expect(cardFileName('../../x')).toBe('qr-x')
    expect(cardFileName('বারান্দা ২')).toBe('qr-বারান্দা-২')
    expect(cardFileName('***')).toBe('qr-card')
  })
})
```

Add to `tests/unit/qr-actions.test.ts`:

```ts
// at the top, with the other imports:
import { loadCardFile } from '@/app/app/tables/card-actions'

// at the end of the file:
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
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run tests/unit/qr-download.test.ts tests/unit/qr-actions.test.ts`
Expected: FAIL: cannot find modules `@/lib/qr/download` and `@/app/app/tables/card-actions`.

- [ ] **Step 3: Write the download helpers**

`src/lib/qr/download.ts`:

```ts
// Downloads of one card, in the browser. The SVG is saved as it is; the PNG is the SVG drawn on a canvas at
// print resolution. Only call these from event handlers (they use the DOM).

export const PRINT_DPI = 300

/** Pixels for a card of this size at PRINT_DPI. */
export function pngSize(widthMm: number, heightMm: number): { width: number; height: number } {
  const px = (mm: number) => Math.round((mm / 25.4) * PRINT_DPI)
  return { width: px(widthMm), height: px(heightMm) }
}

/** A safe file name for a card: qr-<label>, anything but letters (any script), digits, - and _ turned into -. */
export function cardFileName(label: string): string {
  return `qr-${label.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'card'}`
}

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function downloadSvg(svg: string, fileName: string) {
  save(new Blob([svg], { type: 'image/svg+xml' }), `${fileName}.svg`)
}

/** Draws the card SVG on a canvas at 300 dpi (transparent outside the card, e.g. round sticker corners). */
export async function svgToPng(svg: string, widthMm: number, heightMm: number): Promise<Blob> {
  const { width, height } = pngSize(widthMm, heightMm)
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const image = new Image(width, height)
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas unavailable')
    context.drawImage(image, 0, 0, width, height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png export failed'))), 'image/png'),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function downloadPng(svg: string, widthMm: number, heightMm: number, fileName: string) {
  save(await svgToPng(svg, widthMm, heightMm), `${fileName}.png`)
}
```

- [ ] **Step 4: Write the action**

`src/app/app/tables/card-actions.ts` (its own file, so the table actions stay small; `tests/unit/staff-messages.test.ts` scans every `*actions.ts` under `src/app/app`, and `'Table not found'` already has Bangla):

```ts
'use server'

import { fail, parseId } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { renderCard } from '@/lib/qr/card'
import { cardInput } from '@/lib/qr/card-input'
import { cardFileName } from '@/lib/qr/download'
import { loadQrSettings, logoDataUri } from '@/lib/qr/settings-server'
import { showsPoweredBy } from '@/lib/qr/style'
import { tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { createClient } from '@/lib/supabase/server'

export type CardFile =
  | { ok: true; svg: string; fileName: string; widthMm: number; heightMm: number }
  | { ok: false; error: string }

type Staff = { restaurantId: string; lang: 'en' | 'bn' }

/** One card as a stand-alone SVG (logo inlined), with the saved design and the branding rule applied. */
async function cardFile(staff: Staff, url: string, label: string): Promise<CardFile> {
  const settings = await loadQrSettings(staff.restaurantId)
  const logoHref = await logoDataUri(settings.logoPath)
  const card = renderCard(
    cardInput({ url, label, restaurantName: settings.restaurantName, logoHref, lang: staff.lang }),
    settings.style,
    showsPoweredBy(settings.style, settings.brandingRemovable),
  )
  return { ok: true, svg: card.svg, fileName: cardFileName(label), widthMm: card.widthMm, heightMm: card.heightMm }
}

/** A table's card for Download PNG / SVG (managers). */
export async function loadCardFile(tableId: string): Promise<CardFile> {
  const staff = await requireStaff(['manager'])
  const id = parseId(tableId)
  if (!id) return { ok: false, error: 'Table not found' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .select('label, qr_code')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (error) return { ok: false, error: fail('load table for card', error) }
  if (!data) return { ok: false, error: 'Table not found' }
  try {
    return await cardFile(staff, tableUrl(data.qr_code, await requestSiteUrl()), data.label)
  } catch (cause) {
    return { ok: false, error: fail('render card', cause as { message: string }) }
  }
}
```

- [ ] **Step 5: Write the menu items and put them in the row**

`src/app/app/tables/card-download.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { useT } from '@/components/staff-text'
import { GENERIC_ERROR } from '@/lib/actions'
import type { FormState } from '@/lib/forms'
import { menuItemClass } from '@/components/overflow-menu'
import { downloadPng, downloadSvg } from '@/lib/qr/download'
import { loadCardFile, type CardFile } from './card-actions'

type Kind = 'png' | 'svg'

/** Two items for a row's ⋯ menu: the card as a print-quality PNG, or as SVG. Errors go to the row (`onResult`). */
export function CardDownload({
  tableId,
  label,
  onResult,
  load = () => loadCardFile(tableId ?? ''),
}: {
  tableId?: string
  label: string
  onResult: (state: FormState) => void
  load?: () => Promise<CardFile>
}) {
  const t = useT()
  const q = t.tables.qr
  const [busy, setBusy] = useState<Kind | null>(null)

  async function download(kind: Kind) {
    setBusy(kind)
    onResult({})
    try {
      const file = await load()
      if (!file.ok) return onResult({ error: file.error })
      if (kind === 'svg') downloadSvg(file.svg, file.fileName)
      else await downloadPng(file.svg, file.widthMm, file.heightMm, file.fileName)
    } catch {
      onResult({ error: GENERIC_ERROR })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <button type="button" className={menuItemClass} disabled={busy !== null} aria-label={q.downloadAria('PNG', label)} onClick={() => download('png')}>
        {busy === 'png' ? q.preparing : q.downloadPng}
      </button>
      <button type="button" className={menuItemClass} disabled={busy !== null} aria-label={q.downloadAria('SVG', label)} onClick={() => download('svg')}>
        {busy === 'svg' ? q.preparing : q.downloadSvg}
      </button>
    </>
  )
}
```

In `src/app/app/tables/table-row.tsx`:

```tsx
// imports: add useState, the component and keep the rest
import { useActionState, useEffect, useRef, useState } from 'react'
import { CardDownload } from './card-download'

// in TableRow, after the codeState line:
  const [downloadState, setDownloadState] = useState<FormState>({})

// inside <OverflowMenu label={t.tables.moreFor(table.label)}>, as the first children:
            <CardDownload tableId={table.id} label={table.label} onResult={setDownloadState} />
            <MenuDivider />

// in the message block at the bottom, after <FormMessage state={codeState} />:
          <FormMessage state={downloadState} />
```

Add `'src/app/app/tables/card-download.tsx',` to `GUARDED` in `tests/unit/staff-no-english.test.ts` after `'src/app/app/tables/table-row.tsx',`.

- [ ] **Step 6: Run the tests**

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`
Expected: all pass (qr-download 2, qr-actions 9).

- [ ] **Step 7: Commit**

```bash
git add src/lib/qr/download.ts src/app/app/tables/card-actions.ts src/app/app/tables/card-download.tsx src/app/app/tables/table-row.tsx tests/unit/qr-download.test.ts tests/unit/qr-actions.test.ts tests/unit/staff-no-english.test.ts && git commit -m "feat: download a table's card as a print-quality PNG or as SVG" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/lib/qr/download.ts src/app/app/tables/card-actions.ts src/app/app/tables/card-download.tsx src/app/app/tables/table-row.tsx tests/unit/qr-download.test.ts tests/unit/qr-actions.test.ts tests/unit/staff-no-english.test.ts
```

---

### Task 8: Part 3's counter (takeaway) QR uses the design

Part 3 (merged before this part) added `restaurants.takeaway_qr_code` (32 hex, select granted to staff), served to guests on `/t/<code>` like a table code (`src/app/t/[qrCode]/counter-actions.ts`), and shows it on the Tables page in `src/app/app/tables/takeaway-qr-card.tsx` (with `regenerate-takeaway-qr.tsx`). Part 3's plan (`docs/superpowers/plans/2026-11-30-launch-3-staff-orders-takeaway-tickets.md`) was still being written when this plan was, so its Tables-page task was not readable: Step 1 checks how `takeaway-qr-card.tsx` draws its code before changing it. `loadQrSettings` already returns `counterCode` (Task 4).

**Files:**
- Modify: `src/app/app/tables/takeaway-qr-card.tsx` (and the server component that renders it, if the code is drawn there), `src/app/app/tables/print/page.tsx`, `src/app/app/tables/card-actions.ts`, `src/lib/i18n/staff/messages.ts`, `tests/unit/qr-actions.test.ts`

**Interfaces:**
- Consumes: `QrSettings.counterCode`, `t.tables.qr.counterLabel` (Task 4), `renderQr`, `renderCard` (Task 2), `cardFile` and `CardDownload` (Task 7).
- Produces: `loadCounterCardFile(): Promise<CardFile>` (`'Takeaway QR not found'` when there is no code); the counter card first on the print view (`data-testid="qr-card"`, label "Takeaway").

- [ ] **Step 1: See how Part 3 draws the takeaway code**

Run: `grep -n "tableQr\|QRCode\|svg\|takeaway_qr_code" src/app/app/tables/takeaway-qr-card.tsx src/app/app/tables/page.tsx`
Note the line that makes the SVG string (Part 3 had `tableQr(code, base)` from `src/lib/site-server.ts` or `QRCode.toString`) and the prop it passes it through. If Task 6's `tsc` failed on `tableQr` in Part 3's files, Task 6 left them for this step.

- [ ] **Step 2: Draw its thumbnail with the design**

Replace that SVG string with the styled code, using what the Tables page already loads (Task 6: `settings`, `base`, `logoHref`):

```tsx
// src/app/app/tables/page.tsx (server): beside `tables`
const takeawayQr = settings.counterCode
  ? { url: tableUrl(settings.counterCode, base), svg: renderQr(tableUrl(settings.counterCode, base), settings.style, logoHref) }
  : null
```

and pass `takeawayQr` to `<TakeawayQrCard …>` in place of the value it received before (keep its other props). In `takeaway-qr-card.tsx`, add the downloads next to its regenerate control:

```tsx
import { useState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { CardDownload } from './card-download'
import { loadCounterCardFile } from './card-actions'

// inside the component:
const [downloadState, setDownloadState] = useState<FormState>({})
// in its actions area (the component is a client component; add 'use client' if Part 3 made it a server one and
// it has no server-only imports, otherwise put these two lines in a small client child):
<CardDownload label={t.tables.qr.counterLabel} load={loadCounterCardFile} onResult={setDownloadState} />
<FormMessage state={downloadState} />
```

`CardDownload` renders two `menuItemClass` buttons; if the card has no ⋯ menu, wrap them in `<div className="flex flex-wrap gap-2">` and pass them `className` is not needed (the item class works as a plain button).

- [ ] **Step 3: Put the counter card first on the print view**

In `src/app/app/tables/print/page.tsx`, after `const cards = …`, add the counter card and use `allCards` for pagination:

```tsx
const counterCard = settings.counterCode
  ? [
      {
        id: 'counter',
        ...renderCard(
          cardInput({
            url: tableUrl(settings.counterCode, base),
            label: staffText('en').tables.qr.counterLabel,
            restaurantName: settings.restaurantName,
            logoHref,
            lang: staff.lang,
          }),
          settings.style,
          poweredBy,
        ),
      },
    ]
  : []
const allCards = [...counterCard, ...cards]
const pages = paginate(allCards, layout)
```

(remove the old `const pages = paginate(cards, layout)` line; keep `cards.length === 0` for the empty state, so a restaurant with no tables still sees "No active tables yet.").

`e2e/qr-print.spec.ts` counts `qr-card` (2 tables): change its expectation to 3 and read the first table card with `cards.nth(1)` (the first card is now the takeaway card), and add `await expect(cards.first().getByText('Takeaway', { exact: true })).toBeVisible()`. In `e2e/qr-styles.spec.ts` (Task 9) the counts already include the takeaway card.

- [ ] **Step 4: Downloads for the counter card**

Add to `src/app/app/tables/card-actions.ts` (and `import { staffText } from '@/lib/i18n/staff'` with the other imports):

```ts
/** Part 3's counter (takeaway) QR card for Download PNG / SVG (managers). */
export async function loadCounterCardFile(): Promise<CardFile> {
  const staff = await requireStaff(['manager'])
  try {
    const settings = await loadQrSettings(staff.restaurantId)
    if (!settings.counterCode) return { ok: false, error: 'Takeaway QR not found' }
    const label = staffText('en').tables.qr.counterLabel
    return await cardFile(staff, tableUrl(settings.counterCode, await requestSiteUrl()), label)
  } catch (cause) {
    return { ok: false, error: fail('render counter card', cause as { message: string }) }
  }
}
```

Add to `BN` in `src/lib/i18n/staff/messages.ts` (in the QR design group): `'Takeaway QR not found': 'টেকঅ্যাওয়ে QR খুঁজে পাওয়া যায়নি',` (skip if Part 3 already added it).

- [ ] **Step 5: Test**

Add to `tests/unit/qr-actions.test.ts` (the `state.counterCode` field and the `loadQrSettings` mock already exist from Task 4):

```ts
// with the other imports at the top: change the card-actions import to
import { loadCardFile, loadCounterCardFile } from '@/app/app/tables/card-actions'

// at the end of the file:
describe('loadCounterCardFile', () => {
  it('returns the takeaway card with the same design', async () => {
    state.counterCode = 'c0dec0dec0dec0dec0dec0dec0dec0de'
    const file = await loadCounterCardFile()
    expect(file.ok).toBe(true)
    if (!file.ok) return
    expect(file.fileName).toBe('qr-Takeaway')
    expect(file.svg).toContain('https://servdeck.app/t/c0dec0dec0dec0dec0dec0dec0dec0de')
    expect(file.svg).toContain('>Takeaway<')
  })
  it('says so when the restaurant has no takeaway QR', async () => {
    expect(await loadCounterCardFile()).toEqual({ ok: false, error: 'Takeaway QR not found' })
  })
})
```

Run: `npx vitest run && npx tsc --noEmit -p . && npx eslint src tests`, then `caffeinate -i npx playwright test e2e/qr-print.spec.ts --workers=1` and Part 3's takeaway spec (`ls e2e | grep -i takeaway`).
Expected: pass (qr-actions 11); on the print view the first card is "Takeaway" with the restaurant's design.

- [ ] **Step 6: Commit**

```bash
git add src/app/app/tables/takeaway-qr-card.tsx src/app/app/tables/page.tsx src/app/app/tables/print/page.tsx src/app/app/tables/card-actions.ts src/lib/i18n/staff/messages.ts tests/unit/qr-actions.test.ts e2e/qr-print.spec.ts && git commit -m "feat: the takeaway counter QR follows the QR design (thumbnail, print view, downloads)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- src/app/app/tables/takeaway-qr-card.tsx src/app/app/tables/page.tsx src/app/app/tables/print/page.tsx src/app/app/tables/card-actions.ts src/lib/i18n/staff/messages.ts tests/unit/qr-actions.test.ts e2e/qr-print.spec.ts
```

---

### Task 9: End to end, README and full verification

**Files:**
- Create: `e2e/qr-styles.spec.ts`
- Modify: `e2e/admin-helpers.ts` (export `serviceClient`), `README.md`

- [ ] **Step 1: Export the service client for tests**

In `e2e/admin-helpers.ts`, change `function serviceClient() {` to `export function serviceClient() {` (skip if part 8 already exported it).

- [ ] **Step 2: Write `e2e/qr-styles.spec.ts`**

```ts
import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { serviceClient } from './admin-helpers'
import { addTables, openRowMenu, signUpManager } from './helpers'

// Part 10: the QR designer, the print view and the downloads. The plan is set with the service role the way part 8's
// presets set it (Starter: the branding line stays; Standard: it may be removed).
test.describe.configure({ mode: 'serial' })

async function setBranding(restaurantName: string, plan: 'starter' | 'standard', removable: boolean) {
  const { error } = await serviceClient()
    .from('restaurants')
    .update({ plan, qr_branding_removable: removable })
    .eq('name', restaurantName)
  expect(error).toBeNull()
}

function preview(page: Page) {
  return page.getByRole('region', { name: 'Preview' })
}

test('a manager styles the cards, sees them in the preview and the print view, and downloads a PNG', async ({ page }) => {
  const restaurantName = `QR Style Cafe ${Date.now()}`
  await signUpManager(page, restaurantName)
  await setBranding(restaurantName, 'starter', false)
  await page.goto('/app/tables')
  await addTables(page, 2)

  await page.getByRole('link', { name: 'QR design' }).click()
  await expect(page).toHaveURL(/\/app\/tables\/qr$/)

  // Starter: the branding switch is off and locked.
  const remove = page.getByLabel('Remove "Powered by Servdeck"')
  await expect(remove).not.toBeChecked()
  await expect(remove).toBeDisabled()
  await expect(page.getByText('Your plan keeps this line.')).toBeVisible()

  await page.getByRole('group', { name: 'Card template' }).getByLabel('Banner').check()
  await page.getByRole('group', { name: 'Dots', exact: true }).getByLabel('Rounded').check()
  await page.getByRole('group', { name: 'Headline', exact: true }).getByLabel('My own headline').check()
  await page.getByLabel('Headline text').fill('Order from your table')
  await page.getByLabel('Your text, line 1').fill('Wi-Fi: Cafe-Guest')
  await page.getByLabel('Link', { exact: true }).uncheck()

  const card = preview(page).getByRole('group', { name: 'Card for T1' })
  await expect(card.getByText('Order from your table')).toBeVisible()
  await expect(card.getByText('Wi-Fi: Cafe-Guest')).toBeVisible()
  await expect(card.getByText('powered by Servdeck')).toBeVisible()
  await expect(card).not.toContainText('/t/')
  expect(await card.innerHTML()).toContain('a0.3,0.3') // rounded dots

  // A pale colour is refused before it can print.
  await page.getByLabel('Dots colour').fill('#cccccc')
  // (filtered: Next's route announcer is also role=alert)
  const contrast = page.getByRole('alert').filter({ hasText: 'Phones may not read this code; choose a darker colour' })
  await expect(contrast).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save design' })).toBeDisabled()
  await page.getByLabel('Dots colour').fill('#1e3a8a')
  await expect(contrast).toHaveCount(0)

  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'QR design saved' })).toBeVisible()

  // The print view shows the saved design on every card.
  await page.getByRole('link', { name: 'Print cards' }).click()
  await expect(page).toHaveURL(/\/app\/tables\/print$/)
  const cards = page.getByTestId('qr-card')
  await expect(cards).toHaveCount(3) // the takeaway counter card (part 3) and T1, T2
  await expect(cards.first().getByText('Takeaway', { exact: true })).toBeVisible()
  const first = cards.filter({ has: page.getByRole('group', { name: 'Card for T1' }) })
  await expect(first.getByText('Order from your table')).toBeVisible()
  await expect(first.getByText('Wi-Fi: Cafe-Guest')).toBeVisible()
  await expect(first.getByText('powered by Servdeck')).toBeVisible()
  await expect(first).not.toContainText('/t/')
  await expect(first.getByRole('img', { name: 'QR code for T1', exact: true })).toBeVisible()

  // Layouts, printed in this page (no new tab).
  await page.getByRole('link', { name: '6 per A4 page' }).click()
  await expect(page).toHaveURL(/layout=a4-6$/)
  await expect(page.getByRole('region', { name: 'Page 1' }).getByTestId('qr-card')).toHaveCount(3)
  await page.getByRole('link', { name: 'Stickers 50 mm' }).click()
  await expect(page).toHaveURL(/layout=sticker-50$/)
  const tabs = page.context().pages().length
  await page.evaluate(() => {
    const win = window as Window & { printCalls?: number }
    win.printCalls = 0
    win.print = () => {
      win.printCalls = (win.printCalls ?? 0) + 1
    }
  })
  await page.getByRole('button', { name: 'Print / Save as PDF' }).click()
  expect(await page.evaluate(() => (window as Window & { printCalls?: number }).printCalls)).toBe(1)
  await expect(page).toHaveURL(/layout=sticker-50$/)
  expect(page.context().pages()).toHaveLength(tabs)

  // One table's card as a PNG, from its row.
  await page.goto('/app/tables')
  const menu = await openRowMenu(page, 'T1')
  const downloading = page.waitForEvent('download')
  await menu.getByRole('button', { name: 'Download PNG for T1' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('qr-T1.png')
  const bytes = await readFile((await download.path())!)
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect(bytes.length).toBeGreaterThan(10_000)
})

test('on Standard the branding line can be removed', async ({ page }) => {
  const restaurantName = `QR Brand Cafe ${Date.now()}`
  await signUpManager(page, restaurantName)
  await setBranding(restaurantName, 'standard', true)
  await page.goto('/app/tables/qr')
  const remove = page.getByLabel('Remove "Powered by Servdeck"')
  await expect(remove).toBeEnabled()
  await remove.check()
  await expect(preview(page)).not.toContainText('powered by Servdeck')
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'QR design saved' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Remove "Powered by Servdeck"')).toBeChecked()

  // Back on Starter (a plan change), the line returns without the manager doing anything.
  await setBranding(restaurantName, 'starter', false)
  await page.reload()
  await expect(page.getByLabel('Remove "Powered by Servdeck"')).toBeDisabled()
  await expect(preview(page).getByText('powered by Servdeck')).toBeVisible()
})
```

- [ ] **Step 3: Run it alone**

Run: `caffeinate -i npx playwright test e2e/qr-styles.spec.ts --workers=1`
Expected: 2 passed.

- [ ] **Step 4: README**

Add a `## QR code styles` section after `## The bill`:

```markdown
## QR code styles

Tables → **QR design** (managers): code style (square, rounded, round-dot or joined dots; square, rounded or round
corner eyes; dot, eye and background colours; the restaurant logo in the middle), card template (Classic, Tent,
Sticker, Minimal, Banner), card text (Scan to order in English, Bangla or both, or your own headline; two lines of
your own text; show or hide name, logo, table label and link) and ready palettes. Dark-on-light at 4:1 contrast or
more is required. The design is `restaurants.qr_style` (checked by `src/lib/qr/style.ts`, saved through
`save_qr_style`) and applies to every table and the takeaway QR.

The code and the card are drawn as SVG by `src/lib/qr/render.ts` and `card.ts` (from the `qrcode` package's
module matrix); unit tests decode every style back to the URL with jsQR. A logo raises error correction to H and
covers at most 20 % of the code. "Powered by Servdeck" stays unless the restaurant's plan allows removing it
(`qr_branding_removable`, part 8).

Print: Tables → Print QR codes, A4 with 1, 2, 4 or 6 cards a page or 50/70/90 mm stickers, printed from that page.
Download: a table's ⋯ menu → Download PNG (300 dpi) or SVG.
```

- [ ] **Step 5: Full verification**

Run: `npx vitest run`, `npx tsc --noEmit -p .`, `npx eslint`, `npm run test:db 2>&1 | tail -2`, `npm run build 2>&1 | tail -8`, `caffeinate -i npx playwright test --workers=1`.
Expected: all pass (re-run a realtime flake alone). The build succeeds with `qrcode` in the designer's client bundle; `grep -rn "lib/qr\|staff-text\|i18n/staff" src/app/t` prints nothing (no guest page imports any of it).

- [ ] **Step 6: Commit**

```bash
git add e2e/qr-styles.spec.ts e2e/admin-helpers.ts README.md && git commit -m "test: QR designer, print view and PNG download end to end; docs: QR code styles" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -- e2e/qr-styles.spec.ts e2e/admin-helpers.ts README.md
```

---

## Self-review against the spec

| Spec | Task |
|---|---|
| §1 Code style: four dot styles, three eye styles, dot/eye colours, light background, logo in the middle | 1, 2, 5 |
| §1 Templates Classic, Tent (same face both sides), Sticker (round/square), Minimal, Banner | 2 (`renderCard`), 5 |
| §1 Card text: headline default/edit/remove in English, Bangla or both; two own lines ≤ 80; show/hide name, logo, label, link | 1, 2, 5 |
| §1 Palettes and custom colours | 1 (`PALETTES`), 5 |
| §1 Contrast below 4:1 refused with the exact message | 1 (schema), 5 (live alert, Save disabled), 4 (server re-validates), 9 (e2e) |
| §1 Reset to Servdeck default | 4 (`resetQrStyle`), 5 |
| §1 Applies to every table and part 3's counter QR | 6, 8 |
| §2 Powered by Servdeck: Trial/Starter keep it; Standard/Pro/Custom/admin switch may remove; enforced on the server | 1 (`showsPoweredBy`), 3 (`branding_locked`), 4, 5 (locked switch), 9 |
| §3 Print in the same page; A4 1/2/4/6; stickers 50/70/90 mm | 2 (`layouts.ts`), 6, 9 |
| §3 Download one table's card as PNG (print quality) or SVG from its row | 7, 9 |
| §4 `qr_style` jsonb, zod schema, DB size check, managers only, column grant | 1, 3 |
| §4 `renderQr(url, style) → svg`, pure, server and browser; no new runtime dependency; nothing on guest pages | 2, 9 (build + grep) |
| §4 Logo → error correction H, ≤ 20 % | 2 |
| §4 Default texts from the staff dictionaries; own lines as typed | 4 (`cardInput`), 2 (escaped) |
| §6 Unit: every style/logo/colour decodes with jsqr; contrast; schema; branding per plan | 1, 2 |
| §6 pgTAP: only managers save; branding removal refused unless allowed | 3 |
| §6 Playwright: Banner, rounded dots, custom headline, one own line, link removed, preview and print view, Starter switch off and locked, PNG download | 9 |
