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
import { banglaEnabled } from '@/lib/languages'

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
            {style.headlineMode === 'default' && banglaEnabled() && (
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
