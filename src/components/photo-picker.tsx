'use client'

import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { ImageIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { shrinkPhoto, type ShrinkOptions } from '@/lib/menu-import/shrink-photo'

// A photo field that shows the chosen photo before it is sent. A big phone photo is first made smaller in the
// browser (src/lib/menu-import/shrink-photo.ts) and put back into the same file input, so the form's own submit sends
// the smaller file and a 10 MB photo still fits the 4 MB limit. A file the browser cannot read is left as chosen and
// shown by name; the server says why it refuses it.

const UPLOAD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

type Preview = { url: string | null; name: string; size: string }

type Props = {
  /** The field's label (and the file input's accessible name). */
  label: string
  /** The form field; leave out when the parent keeps the file itself (onChoose). */
  name?: string
  /** Shrinking: dish photos and logos never need the menu reader's 2576 px. */
  shrink?: ShrinkOptions
  /** Called once the (shrunk) photo is in the input, or the choice was cleared: e.g. useImageSizeGuard().check. */
  onReady?: (input: HTMLInputElement) => void
  /** The chosen (shrunk) photo, or null once it is removed. */
  onChoose?: (file: File | null) => void
  disabled?: boolean
  /** How the preview is cropped: cover for dish photos, contain for logos. */
  fit?: 'cover' | 'contain'
}

function sizeText(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function PhotoPicker({ label, name, shrink, onReady, onChoose, disabled, fit = 'cover' }: Props) {
  const t = useT()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [preparing, setPreparing] = useState(false)
  const choice = useRef(0)

  // Free the thumbnail when it changes or the field goes away.
  useEffect(() => () => {
    if (preview?.url) URL.revokeObjectURL(preview.url)
  }, [preview])

  // A form reset (React resets a form after its action) empties the input: drop the preview with it.
  useEffect(() => {
    const form = input.current?.form
    if (!form) return
    const onReset = () => {
      choice.current += 1
      setPreview(null)
    }
    form.addEventListener('reset', onReset)
    return () => form.removeEventListener('reset', onReset)
  }, [])

  async function onChange(event: ChangeEvent<HTMLInputElement>) {
    const field = event.currentTarget
    const file = field.files?.[0]
    const mine = ++choice.current
    if (!file) {
      setPreview(null)
      onReady?.(field)
      onChoose?.(null)
      return
    }
    setPreparing(true)
    const ready = await shrinkPhoto(file, shrink).catch(() => file)
    if (mine !== choice.current) return
    if (ready !== file) {
      const files = new DataTransfer()
      files.items.add(ready)
      field.files = files.files
    }
    setPreparing(false)
    setPreview({
      url: UPLOAD_TYPES.has(ready.type) ? URL.createObjectURL(ready) : null,
      name: ready.name,
      size: sizeText(ready.size),
    })
    onReady?.(field)
    onChoose?.(ready)
  }

  function clear() {
    const field = input.current
    if (!field) return
    choice.current += 1
    field.value = ''
    setPreview(null)
    onReady?.(field)
    onChoose?.(null)
  }

  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-neutral-700" aria-hidden>
        {label}
      </span>
      <input
        ref={input}
        id={id}
        type="file"
        name={name}
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        aria-label={label}
        disabled={disabled}
        onChange={(event) => void onChange(event)}
        className="peer sr-only"
      />
      {preview ? (
        <div className="flex items-center gap-4 rounded-lg border border-line bg-white p-3 shadow-sm">
          {preview.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview (object URL), not a served image
            <img
              src={preview.url}
              alt={t.menu.chosenPhoto(preview.name)}
              // Not a picture this browser can show (the server will say why it refuses it): show the icon instead.
              onError={() => setPreview((current) => (current ? { ...current, url: null } : current))}
              className={`h-24 w-24 shrink-0 rounded-lg border border-line bg-mist ${fit === 'cover' ? 'object-cover' : 'object-contain p-1'}`}
            />
          ) : (
            <span aria-hidden className="flex h-24 w-24 shrink-0 items-center justify-center rounded-lg border border-dashed border-neutral-300 bg-mist text-muted">
              <ImageIcon className="h-6 w-6" />
            </span>
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm">
              <span className="block truncate font-medium text-ink">{preview.name}</span>
              <span className="text-muted tabular-nums">{preview.size}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <label htmlFor={id} className="btn-secondary cursor-pointer">
                {t.menu.change}
              </label>
              <button type="button" className="btn-secondary" onClick={clear} disabled={disabled}>
                {t.common.remove}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <label
          htmlFor={id}
          className="flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed border-line bg-paper px-4 py-4 transition-colors hover:border-neutral-300 peer-focus-visible:ring-2 peer-focus-visible:ring-brand/40"
        >
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-muted shadow-sm">
            <ImageIcon className="h-5 w-5" />
          </span>
          <span className="text-sm">
            <span className="block font-medium text-ink">{preparing ? t.menu.preparingPhoto : t.menu.choosePhoto}</span>
            <span className="text-muted">{t.menu.choosePhotoHelp}</span>
          </span>
        </label>
      )}
    </div>
  )
}
