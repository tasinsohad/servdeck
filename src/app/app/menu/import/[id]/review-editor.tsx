'use client'

import { useRouter } from 'next/navigation'
import { useActionState, useId, useMemo, useRef, useState } from 'react'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import { useMessage } from '@/components/staff-text'
import { PhotoPicker } from '@/components/photo-picker'
import { AlertIcon, CheckIcon, PlusIcon, SparklesIcon, XIcon } from '@/components/icons'
import type { FormState } from '@/lib/forms'
import { DISH_PHOTO } from '@/lib/images'
import { toApplyPayload, type DraftIssue } from '@/lib/menu-import/apply'
import {
  NEW_CATEGORY,
  countFlags,
  type DraftCategory,
  type DraftDish,
  type DraftGroup,
  type DraftOption,
  type PriceFlag,
  type ReviewDraft,
} from '@/lib/menu-import/draft'
import {
  confirmDishPrice,
  confirmOptionPrice,
  editCategory,
  editDish,
  editGroup,
  editOption,
  removeCategory,
  removeDish,
  removeGroup,
  removeOption,
} from '@/lib/menu-import/edit'
import { fixLinesMessage, flagsMessage, readyMessage } from '@/lib/menu-import/status'
import { uploadDishPhoto } from '@/app/app/menu/items/[id]/actions'
import { applyMenuImport, discardMenuImport, type ApplyState } from '../actions'

type ExistingCategory = { id: string; nameEn: string }
type Change = (edit: (draft: ReviewDraft) => ReviewDraft) => void
/** A dish's chosen photo (by draft key), or null to drop it. */
type ChoosePhoto = (dishKey: string, file: File | null) => void
type Issues = Map<string, string[]>

const REMOVE = 'inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-neutral-600 transition-colors hover:bg-mist hover:text-ink'

function byKey(issues: DraftIssue[]): Issues {
  const map: Issues = new Map()
  for (const issue of issues) map.set(issue.key, [...(map.get(issue.key) ?? []), issue.message])
  return map
}

/**
 * The review screen: one draft edited in the browser; "Add to menu" sends it once (apply_menu_import). Dish photos
 * picked here stay in the browser until then: once the dishes exist, each photo is uploaded to its dish
 * (uploadDishPhoto, the dish page's own action), and a photo that fails is reported on the next page.
 */
export function ReviewEditor({
  importId,
  initial,
  categories,
}: {
  importId: string
  initial: ReviewDraft
  categories: ExistingCategory[]
}) {
  const [draft, setDraft] = useState(initial)
  const change: Change = (edit) => setDraft((current) => edit(current))
  const built = useMemo(
    () =>
      toApplyPayload(
        draft,
        categories.map((category) => category.id),
      ),
    [draft, categories],
  )
  const issues = useMemo(() => byKey(built.ok ? [] : built.issues), [built])
  const translate = useMessage()
  const flags = countFlags(draft)
  const router = useRouter()
  const [photos, setPhotos] = useState<Record<string, File>>({})
  // The same photos for the action below, which reads them when it runs (not as they were when it was rendered).
  const photosNow = useRef<Record<string, File>>({})
  const choosePhoto: ChoosePhoto = (dishKey, file) => {
    const next = { ...photosNow.current }
    if (file) next[dishKey] = file
    else delete next[dishKey]
    photosNow.current = next
    setPhotos(next)
  }
  const [progress, setProgress] = useState<string | undefined>()
  const [applied, applyAction, applying] = useActionState<ApplyState, FormData>(async (prev, form) => {
    const result = await applyMenuImport(importId, prev, form)
    const dishIds = result.dishIds
    if (!dishIds) return result
    const waiting = Object.entries(photosNow.current).filter(([key]) => dishIds[key])
    let missed = 0
    for (const [index, [key, file]] of waiting.entries()) {
      setProgress(`Saving dish photo ${index + 1} of ${waiting.length}…`)
      const data = new FormData()
      data.set('photo', file)
      const saved = await uploadDishPhoto(dishIds[key], {}, data).catch(() => ({ error: 'failed' }))
      if (saved.error) missed += 1
    }
    setProgress(undefined)
    router.replace(`/app/menu/import/${importId}${missed > 0 ? `?photosMissed=${missed}` : ''}`)
    router.refresh()
    return { message: result.message }
  }, {})
  const photoCount = Object.keys(photos).filter((key) => draft.categories.some((c) => c.dishes.some((d) => d.key === key))).length
  const [discarded, discardAction, discarding] = useActionState<FormState, FormData>(
    discardMenuImport.bind(null, importId),
    {},
  )

  return (
    <div className="space-y-6">
      {draft.categories.map((category) => (
        <CategoryCard
          key={category.key}
          category={category}
          existing={categories}
          issues={issues}
          change={change}
          choosePhoto={choosePhoto}
        />
      ))}

      <section
        aria-label="Add to menu"
        className="card sticky z-30 space-y-3 p-4 shadow-lg max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] sm:p-5 lg:bottom-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            {flags > 0 ? (
              <p className="chip border border-amber-200 bg-amber-50 text-amber-800">
                <AlertIcon className="h-3.5 w-3.5" />
                {translate(flagsMessage(flags))}
              </p>
            ) : built.ok ? (
              <p className="flex items-start gap-2 text-sm text-neutral-700">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                <span>{translate(readyMessage(built.dishes))}</span>
              </p>
            ) : (
              <p className="text-sm font-medium text-red-700">{translate(fixLinesMessage(built.issues.length))}</p>
            )}
            <Problems messages={issues.get('draft')} />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <form action={discardAction}>
              <ConfirmSubmit
                message="Discard this import? Nothing from it is added to your menu."
                disabled={discarding || applying}
                className="btn-danger min-h-11"
              >
                Discard import
              </ConfirmSubmit>
            </form>
            <form action={applyAction}>
              <input type="hidden" name="draft" value={JSON.stringify(draft)} />
              <input type="hidden" name="withPhotos" value={photoCount > 0 ? '1' : '0'} />
              <button disabled={!built.ok || applying || discarding} className="btn-action min-h-11">
                <PlusIcon />
                Add to menu
              </button>
            </form>
          </div>
        </div>
        {photoCount > 0 && !applying && (
          <p className="text-sm text-muted">
            {photoCount === 1 ? '1 dish photo is' : `${photoCount} dish photos are`} saved with the dishes.
          </p>
        )}
        {progress && (
          <p role="status" className="text-sm font-medium text-neutral-700">
            {progress}
          </p>
        )}
        {!progress && <FormMessage state={{ error: applied.error }} />}
        <FormMessage state={discarded} />
      </section>
    </div>
  )
}

function CategoryCard({
  category,
  existing,
  issues,
  change,
  choosePhoto,
}: {
  category: DraftCategory
  existing: ExistingCategory[]
  issues: Issues
  change: Change
  choosePhoto: ChoosePhoto
}) {
  const name = category.nameEn || category.nameBn || 'Untitled category'
  const into = existing.find((c) => c.id === category.target)
  const selectId = useId()
  return (
    <section aria-label={`Imported category ${name}`} className="card overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 border-b border-line bg-mist/50 px-4 py-4 sm:px-6">
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-base font-semibold text-ink">{name}</h2>
          {category.nameBn && category.nameEn && (
            <p lang="bn" className="break-words text-sm text-muted">
              {category.nameBn}
            </p>
          )}
          <p className="mt-0.5 text-xs text-muted tabular-nums">
            {category.dishes.length === 1 ? '1 dish' : `${category.dishes.length} dishes`}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Remove category: ${name}`}
          className={REMOVE}
          onClick={() => change((d) => removeCategory(d, category.key))}
        >
          <XIcon className="h-4 w-4" />
          Remove category
        </button>
      </div>
      <div className="space-y-4 p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={selectId} className="mb-1.5 block text-sm font-medium text-neutral-700">
              Add to
            </label>
            <select
              id={selectId}
              className="input"
              value={category.target}
              onChange={(event) => {
                const target = event.target.value
                change((d) => editCategory(d, category.key, { target }))
              }}
            >
              <option value={NEW_CATEGORY}>A new category</option>
              {existing.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameEn} (on your menu)
                </option>
              ))}
            </select>
          </div>
          {category.target !== NEW_CATEGORY && (
            <p className="self-end pb-2 text-sm text-neutral-600">
              These dishes go into {into?.nameEn ?? 'the category you picked'}, after its own dishes.
            </p>
          )}
        </div>
        {category.target === NEW_CATEGORY && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              label="Category name in English"
              value={category.nameEn}
              auto={category.auto.includes('nameEn')}
              onChange={(nameEn) => change((d) => editCategory(d, category.key, { nameEn }))}
            />
            <TextInput
              label="Category name in Bangla"
              lang="bn"
              value={category.nameBn}
              auto={category.auto.includes('nameBn')}
              onChange={(nameBn) => change((d) => editCategory(d, category.key, { nameBn }))}
            />
          </div>
        )}
        <Problems messages={issues.get(category.key)} />
        <div className="space-y-4">
          {category.dishes.map((dish) => (
            <DishCard key={dish.key} dish={dish} issues={issues} change={change} choosePhoto={choosePhoto} />
          ))}
        </div>
      </div>
    </section>
  )
}

function DishCard({
  dish,
  issues,
  change,
  choosePhoto,
}: {
  dish: DraftDish
  issues: Issues
  change: Change
  choosePhoto: ChoosePhoto
}) {
  const name = dish.nameEn || dish.nameBn || 'Untitled dish'
  const edit = (patch: Parameters<typeof editDish>[2]) => change((d) => editDish(d, dish.key, patch))
  return (
    <article
      aria-label={`Dish ${name}`}
      className={`space-y-4 rounded-lg border border-line bg-white p-4 ${dish.flag ? 'border-l-4 border-l-amber-500' : ''}`}
    >
      <div className="flex flex-wrap items-start gap-2">
        <h3 className="min-w-0 flex-1 break-words text-sm font-semibold text-ink">{name}</h3>
        {dish.flag && (
          <span className="chip border border-amber-200 bg-amber-50 text-amber-800">
            <AlertIcon className="h-3.5 w-3.5" />
            Price needs checking
          </span>
        )}
        <button
          type="button"
          aria-label={`Remove dish: ${name}`}
          className={`${REMOVE} -my-2 -mr-2`}
          onClick={() => change((d) => removeDish(d, dish.key))}
        >
          <XIcon className="h-4 w-4" />
          Remove dish
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput
          label="Name in English"
          value={dish.nameEn}
          auto={dish.auto.includes('nameEn')}
          onChange={(nameEn) => edit({ nameEn })}
        />
        <TextInput
          label="Name in Bangla"
          lang="bn"
          value={dish.nameBn}
          auto={dish.auto.includes('nameBn')}
          onChange={(nameBn) => edit({ nameBn })}
        />
        <TextInput
          label="Description in English"
          multiline
          value={dish.descriptionEn}
          auto={dish.auto.includes('descriptionEn')}
          onChange={(descriptionEn) => edit({ descriptionEn })}
        />
        <TextInput
          label="Description in Bangla"
          lang="bn"
          multiline
          value={dish.descriptionBn}
          auto={dish.auto.includes('descriptionBn')}
          onChange={(descriptionBn) => edit({ descriptionBn })}
        />
      </div>
      <PriceInput
        label="Price (৳)"
        name={name}
        value={dish.price}
        printed={dish.printed}
        flag={dish.flag}
        onChange={(price) => edit({ price })}
        onConfirm={() => change((d) => confirmDishPrice(d, dish.key))}
      />
      <Problems messages={issues.get(dish.key)} />
      <PhotoPicker
        label="Dish photo (optional)"
        shrink={DISH_PHOTO}
        onChoose={(file) => choosePhoto(dish.key, file)}
      />
      {dish.groups.length > 0 && (
        <div className="space-y-3">
          {dish.groups.map((group) => (
            <GroupEditor key={group.key} group={group} issues={issues} change={change} />
          ))}
        </div>
      )}
    </article>
  )
}

function GroupEditor({ group, issues, change }: { group: DraftGroup; issues: Issues; change: Change }) {
  const name = group.nameEn || group.nameBn || 'Untitled group'
  const edit = (patch: Parameters<typeof editGroup>[2]) => change((d) => editGroup(d, group.key, patch))
  return (
    <div role="group" aria-label={`Option group ${name}`} className="space-y-3 rounded-lg border border-line bg-paper p-3 sm:p-4">
      <div className="flex flex-wrap items-start gap-2">
        <p className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-neutral-600">
          Option group · {name}
        </p>
        <button
          type="button"
          aria-label={`Remove group: ${name}`}
          className={`${REMOVE} -my-2 -mr-2`}
          onClick={() => change((d) => removeGroup(d, group.key))}
        >
          <XIcon className="h-4 w-4" />
          Remove group
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_8rem_8rem]">
        <TextInput
          label="Group name in English"
          value={group.nameEn}
          auto={group.auto.includes('nameEn')}
          onChange={(nameEn) => edit({ nameEn })}
        />
        <TextInput
          label="Group name in Bangla"
          lang="bn"
          value={group.nameBn}
          auto={group.auto.includes('nameBn')}
          onChange={(nameBn) => edit({ nameBn })}
        />
        <NumberInput label="Minimum choices" value={group.minSelect} onChange={(minSelect) => edit({ minSelect })} />
        <NumberInput label="Maximum choices" value={group.maxSelect} onChange={(maxSelect) => edit({ maxSelect })} />
      </div>
      <Problems messages={issues.get(group.key)} />
      <ul className="space-y-2">
        {group.options.map((option) => (
          <li key={option.key}>
            <OptionRow option={option} issues={issues} change={change} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function OptionRow({ option, issues, change }: { option: DraftOption; issues: Issues; change: Change }) {
  const name = option.nameEn || option.nameBn || 'Untitled option'
  const edit = (patch: Parameters<typeof editOption>[2]) => change((d) => editOption(d, option.key, patch))
  return (
    <div
      role="group"
      aria-label={`Option ${name}`}
      className={`space-y-3 rounded-lg border border-line bg-white p-3 ${option.flag ? 'border-l-4 border-l-amber-500' : ''}`}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
        <TextInput
          label="Option name in English"
          value={option.nameEn}
          auto={option.auto.includes('nameEn')}
          onChange={(nameEn) => edit({ nameEn })}
        />
        <TextInput
          label="Option name in Bangla"
          lang="bn"
          value={option.nameBn}
          auto={option.auto.includes('nameBn')}
          onChange={(nameBn) => edit({ nameBn })}
        />
        <div className="flex items-end sm:col-span-2 lg:col-span-1">
          <button
            type="button"
            aria-label={`Remove option: ${name}`}
            className={REMOVE}
            onClick={() => change((d) => removeOption(d, option.key))}
          >
            <XIcon className="h-4 w-4" />
            Remove option
          </button>
        </div>
      </div>
      <PriceInput
        label="Extra price (৳)"
        name={name}
        value={option.priceDelta}
        printed={option.printed}
        flag={option.flag}
        onChange={(priceDelta) => edit({ priceDelta })}
        onConfirm={() => change((d) => confirmOptionPrice(d, option.key))}
      />
      <Problems messages={issues.get(option.key)} />
    </div>
  )
}

function AutoChip() {
  return (
    <span className="chip bg-mist text-neutral-700">
      <SparklesIcon className="h-3 w-3" />
      Auto-translated
    </span>
  )
}

function TextInput({
  label,
  value,
  auto,
  lang,
  multiline,
  onChange,
}: {
  label: string
  value: string
  auto: boolean
  lang?: string
  multiline?: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex min-h-5 flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-neutral-700">
          {label}
        </label>
        {auto && <AutoChip />}
      </div>
      {multiline ? (
        <textarea
          id={id}
          rows={2}
          className="input"
          lang={lang}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input id={id} className="input" lang={lang} value={value} onChange={(event) => onChange(event.target.value)} />
      )}
    </div>
  )
}

function NumberInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block min-h-5 text-sm font-medium text-neutral-700">{label}</span>
      <input
        type="number"
        min={0}
        max={20}
        inputMode="numeric"
        className="input tabular-nums"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function PriceInput({
  label,
  name,
  value,
  printed,
  flag,
  onChange,
  onConfirm,
}: {
  label: string
  name: string
  value: string
  printed: string
  flag: PriceFlag | null
  onChange: (value: string) => void
  onConfirm: () => void
}) {
  const id = useId()
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-40">
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-neutral-700">
          {label}
        </label>
        <input
          id={id}
          className={`input tabular-nums ${flag ? 'border-amber-500 bg-amber-50' : ''}`}
          inputMode="decimal"
          aria-invalid={flag !== null}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {printed && (
        <p className="pb-2.5 text-sm text-muted">
          On the menu: <span className="font-medium text-ink tabular-nums">{printed}</span>
        </p>
      )}
      {flag === 'unsure' && (
        <button type="button" aria-label={`Price is right: ${name}`} className="btn-secondary min-h-10" onClick={onConfirm}>
          <CheckIcon className="h-4 w-4 text-brand" />
          Price is right
        </button>
      )}
    </div>
  )
}

function Problems({ messages }: { messages?: string[] }) {
  const translate = useMessage()
  if (!messages || messages.length === 0) return null
  return (
    <ul className="space-y-1 text-sm font-medium text-red-700">
      {messages.map((message) => (
        <li key={message}>{translate(message)}</li>
      ))}
    </ul>
  )
}
