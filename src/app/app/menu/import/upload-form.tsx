'use client'

import { useEffect, useState, useTransition, type ChangeEvent, type FormEvent } from 'react'
import { FormMessage } from '@/components/form-message'
import { CameraIcon, SparklesIcon } from '@/components/icons'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import { MAX_IMPORT_PHOTOS, NO_PHOTOS, TOO_MANY_PHOTOS } from '@/lib/menu-import/status'
import { removeImportPhotos, startMenuImport, uploadImportPhoto } from './actions'

type Preview = { name: string; size: string; url: string }

function sizeText(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * Sends the photos one by one (each request stays under Vercel's 4.5 MB body limit), then starts the import;
 * startMenuImport redirects to the import's progress page.
 */
export function UploadForm() {
  const guard = useImageSizeGuard()
  const [files, setFiles] = useState<File[]>([])
  const [previews, setPreviews] = useState<Preview[]>([])
  const [error, setError] = useState<string | undefined>()
  const [progress, setProgress] = useState<string | undefined>()
  const [pending, startTransition] = useTransition()

  // Thumbnails are object URLs: free them when the choice changes or the form goes away.
  useEffect(() => () => previews.forEach((preview) => URL.revokeObjectURL(preview.url)), [previews])

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    guard.inputProps.onChange(event)
    const chosen = Array.from(event.currentTarget.files ?? [])
    setFiles(chosen)
    setError(chosen.length > MAX_IMPORT_PHOTOS ? TOO_MANY_PHOTOS : undefined)
    setPreviews(
      chosen.slice(0, MAX_IMPORT_PHOTOS).map((file) => ({
        name: file.name,
        size: sizeText(file.size),
        url: URL.createObjectURL(file),
      })),
    )
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    guard.onSubmit(event)
    if (event.defaultPrevented) return
    event.preventDefault()
    if (files.length === 0 || files.length > MAX_IMPORT_PHOTOS) {
      setError(files.length === 0 ? NO_PHOTOS : TOO_MANY_PHOTOS)
      return
    }
    setError(undefined)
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

  return (
    <section aria-label="Upload" className="card">
      <div className="border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-base font-semibold text-ink">Upload menu photos</h2>
        <p className="mt-0.5 text-sm text-muted">Nothing goes on your menu until you check it and choose Add to menu.</p>
      </div>
      <form aria-label="Upload menu photos" onSubmit={onSubmit} className="space-y-4 p-4 sm:p-6">
        <label className="block rounded-lg border-2 border-dashed border-line bg-paper p-4 transition-colors hover:border-neutral-300 sm:p-6">
          <span className="flex items-center gap-3">
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-muted shadow-sm">
              <CameraIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink">Menu photos</span>
            </span>
          </span>
          <input
            type="file"
            name="photos"
            multiple
            accept="image/jpeg,image/png,image/webp"
            aria-describedby="menu-photos-help"
            disabled={pending}
            onChange={onChange}
            className="mt-3 block w-full text-sm text-muted file:mr-3 file:min-h-10 file:cursor-pointer file:rounded-lg file:border file:border-line file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:text-ink hover:file:bg-mist"
          />
        </label>
        <p id="menu-photos-help" className="text-sm text-muted">
          1 to 5 photos, JPEG, PNG or WebP, up to 4 MB each. Take them straight on, in good light, one page per photo.
        </p>

        {previews.length > 0 && (
          <ul aria-label="Chosen photos" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {previews.map((preview, index) => (
              <li key={preview.url} className="overflow-hidden rounded-lg border border-line bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview (object URL), not a served image */}
                <img src={preview.url} alt="" className="aspect-[4/3] w-full bg-mist object-cover" />
                <p className="truncate px-2 py-1.5 text-xs text-neutral-600">
                  <span className="font-medium text-ink">Page {index + 1}</span> · <span className="tabular-nums">{preview.size}</span>
                </p>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button disabled={pending} className="btn-action min-h-11">
            <SparklesIcon />
            Read my menu
          </button>
          {progress && (
            <p role="status" className="text-sm text-neutral-600">
              {progress}
            </p>
          )}
        </div>
        <FormMessage state={{ error: guard.error ?? error }} />
      </form>
    </section>
  )
}
