'use client'

import { useEffect, useRef, useState, useTransition, type ChangeEvent, type DragEvent, type FormEvent } from 'react'
import { FormMessage } from '@/components/form-message'
import { CameraIcon, PlusIcon, SparklesIcon, XIcon } from '@/components/icons'
import { IMAGE_ERRORS, MAX_IMAGE_BYTES } from '@/lib/images'
import { shrinkPhoto } from '@/lib/menu-import/shrink-photo'
import { MAX_IMPORT_PHOTOS, NO_PHOTOS, TOO_MANY_PHOTOS } from '@/lib/menu-import/status'
import { removeImportPhotos, startMenuImport, uploadImportPhoto } from './actions'

// Step 1 of an import: choose the menu photos, see them, then go ahead. Big phone photos are shrunk in the browser
// first (src/lib/menu-import/shrink-photo.ts), so a 10 MB photo still fits the 4 MB upload limit. Each photo is then
// sent on its own (Vercel caps a request at 4.5 MB) and startMenuImport redirects to the import's progress page.

type Photo = { id: string; file: File; url: string; size: string }

// HEIC is accepted for iPhones: Safari turns it into a JPEG here; other browsers say it can't be used.
const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif'
const UPLOAD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function sizeText(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

let nextId = 0

export function UploadForm() {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [error, setError] = useState<string | undefined>()
  const [progress, setProgress] = useState<string | undefined>()
  const [preparing, setPreparing] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [pending, startTransition] = useTransition()
  const urls = useRef(new Set<string>())
  const busy = pending || preparing

  // Thumbnails are object URLs: free whatever is left when the form goes away.
  useEffect(() => {
    const live = urls.current
    return () => live.forEach((url) => URL.revokeObjectURL(url))
  }, [])

  async function addFiles(chosen: File[]) {
    if (chosen.length === 0) return
    const room = MAX_IMPORT_PHOTOS - photos.length
    setError(chosen.length > room ? TOO_MANY_PHOTOS : undefined)
    const taken = chosen.slice(0, Math.max(0, room))
    if (taken.length === 0) return
    setPreparing(true)
    try {
      const ready = await Promise.all(taken.map((file) => shrinkPhoto(file)))
      // A photo this browser could not read (e.g. HEIC outside Safari) comes back as it was.
      const wrongType = ready.some((file) => !UPLOAD_TYPES.has(file.type))
      const tooBig = ready.some((file) => UPLOAD_TYPES.has(file.type) && file.size > MAX_IMAGE_BYTES)
      if (wrongType || tooBig) setError(wrongType ? IMAGE_ERRORS.wrongType : IMAGE_ERRORS.tooBig)
      const added = ready
        .filter((file) => UPLOAD_TYPES.has(file.type) && file.size <= MAX_IMAGE_BYTES)
        .map((file) => {
          const url = URL.createObjectURL(file)
          urls.current.add(url)
          return { id: `photo-${++nextId}`, file, url, size: sizeText(file.size) }
        })
      setPhotos((current) => [...current, ...added].slice(0, MAX_IMPORT_PHOTOS))
    } finally {
      setPreparing(false)
    }
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(event.currentTarget.files ?? [])
    // Cleared, so choosing more photos (or the same one again) always fires a change.
    event.currentTarget.value = ''
    void addFiles(chosen)
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault()
    setDragging(false)
    if (busy) return
    void addFiles(Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith('image/')))
  }

  function remove(id: string) {
    setPhotos((current) => {
      const gone = current.find((photo) => photo.id === id)
      if (gone) {
        URL.revokeObjectURL(gone.url)
        urls.current.delete(gone.url)
      }
      return current.filter((photo) => photo.id !== id)
    })
    setError(undefined)
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (photos.length === 0 || photos.length > MAX_IMPORT_PHOTOS) {
      setError(photos.length === 0 ? NO_PHOTOS : TOO_MANY_PHOTOS)
      return
    }
    setError(undefined)
    const files = photos.map((photo) => photo.file)
    startTransition(async () => {
      const paths: string[] = []
      for (const [index, file] of files.entries()) {
        setProgress(`Uploading photo ${index + 1} of ${files.length}…`)
        const data = new FormData()
        data.set('photo', file)
        const uploaded = await uploadImportPhoto(data)
        if ('error' in uploaded) {
          await removeImportPhotos(paths)
          setProgress(undefined)
          setError(uploaded.error)
          return
        }
        paths.push(uploaded.path)
      }
      setProgress('Starting the menu reader…')
      // On success the action redirects, so a result only comes back when it was refused.
      const result = await startMenuImport(paths)
      setProgress(undefined)
      if (result?.error) setError(result.error)
    })
  }

  const full = photos.length >= MAX_IMPORT_PHOTOS

  return (
    <section aria-label="Upload" className="card">
      <div className="border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-base font-semibold text-ink">
          {photos.length === 0 ? 'Upload menu photos' : 'Check your photos'}
        </h2>
        <p className="mt-0.5 text-sm text-muted">
          {photos.length === 0
            ? 'Nothing goes on your menu until you check it and choose Add to menu.'
            : 'Make sure each page is sharp and fully in the photo, then read the menu.'}
        </p>
      </div>
      <form aria-label="Upload menu photos" onSubmit={onSubmit} className="space-y-4 p-4 sm:p-6">
        {photos.length > 0 && (
          <ul aria-label="Chosen photos" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((photo, index) => (
              <li key={photo.id} className="relative overflow-hidden rounded-lg border border-line bg-white shadow-sm">
                <a href={photo.url} target="_blank" rel="noreferrer" aria-label={`Open page ${index + 1} full size`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local preview (object URL), not a served image */}
                  <img src={photo.url} alt={`Menu page ${index + 1}`} className="aspect-[3/4] w-full bg-mist object-contain" />
                </a>
                <button
                  type="button"
                  onClick={() => remove(photo.id)}
                  disabled={busy}
                  aria-label={`Remove page ${index + 1}`}
                  className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-ink shadow ring-1 ring-line transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                >
                  <XIcon className="h-4 w-4" aria-hidden />
                </button>
                <p className="truncate border-t border-line px-2 py-1.5 text-xs text-neutral-600">
                  <span className="font-medium text-ink">Page {index + 1}</span> · <span className="tabular-nums">{photo.size}</span>
                </p>
              </li>
            ))}
          </ul>
        )}

        {!full && (
          <label
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed px-4 text-center transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-brand/40 ${
              photos.length === 0 ? 'py-10' : 'py-5'
            } ${dragging ? 'border-brand bg-brand-tint' : 'border-line bg-paper hover:border-neutral-300'}`}
          >
            <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-lg bg-white text-muted shadow-sm">
              {photos.length === 0 ? <CameraIcon className="h-5 w-5" /> : <PlusIcon className="h-5 w-5" />}
            </span>
            <span className="text-sm font-semibold text-ink">
              {photos.length === 0 ? 'Menu photos' : 'Add another page'}
            </span>
            <span className="text-xs text-muted">
              {preparing ? 'Preparing photos…' : 'Tap to take or choose photos, or drop them here'}
            </span>
            <input
              type="file"
              name="photos"
              multiple
              accept={ACCEPT}
              aria-describedby="menu-photos-help"
              aria-label={photos.length === 0 ? 'Menu photos' : 'Add another page'}
              disabled={busy}
              onChange={onChange}
              className="sr-only"
            />
          </label>
        )}
        <p id="menu-photos-help" className="text-sm text-muted">
          Up to {MAX_IMPORT_PHOTOS} photos, one page each, straight on and in good light. Large phone photos are made
          smaller for you.
        </p>

        <FormMessage state={{ error }} />

        {photos.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <button disabled={busy} className="btn-action min-h-11">
              <SparklesIcon />
              Read my menu
            </button>
            <span className="text-sm text-muted">
              {photos.length} {photos.length === 1 ? 'photo' : 'photos'} ready
            </span>
            {progress && (
              <p role="status" className="w-full text-sm font-medium text-neutral-700">
                {progress}
              </p>
            )}
          </div>
        )}
      </form>
    </section>
  )
}
