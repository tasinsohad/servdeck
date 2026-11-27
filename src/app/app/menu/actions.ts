'use server'

import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, STAFF_MENU_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { firstIssue, formFields, formValues, type FormState } from '@/lib/forms'
import { fail, parseId } from '@/lib/actions'
import { limitMessage, uploadRefusal } from '@/lib/limits'
import { readImage, type ImageFile } from '@/lib/images'
import { removeImage, uploadImage } from '@/lib/storage'
import { CATEGORY_FIELDS, DISH_FIELDS, categorySchema, dishSchema, parseGroupsField } from '@/lib/menu/schemas'
import { isDirection, moveInOrder, type Direction } from '@/lib/menu/sort'

const MENU = '/app/menu'
const HAS_DISHES = 'Move or delete its dishes first'
const CATEGORY_NOT_FOUND = 'Category not found'
const DISH_NOT_FOUND = 'Dish not found. It may have been deleted.'

export async function addCategory(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const parsed = categorySchema.safeParse(formFields(form, CATEGORY_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const supabase = await createClient()
  const { data: last, error: readError } = await supabase
    .from('menu_categories')
    .select('sort')
    .eq('restaurant_id', staff.restaurantId)
    .order('sort', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (readError) return { error: fail('read categories', readError), values: formValues(form) }

  const { error } = await supabase.from('menu_categories').insert({
    restaurant_id: staff.restaurantId,
    name_en: parsed.data.nameEn,
    name_bn: parsed.data.nameBn,
    sort: (last?.sort ?? -1) + 1,
  })
  if (error) return { error: fail('insert category', error), values: formValues(form) }

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  return { message: `Added ${parsed.data.nameEn}` }
}

export async function updateCategory(categoryId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(categoryId)
  if (!id) return { error: CATEGORY_NOT_FOUND }
  const parsed = categorySchema.safeParse(formFields(form, CATEGORY_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const supabase = await createClient()
  const { error } = await supabase
    .from('menu_categories')
    .update({ name_en: parsed.data.nameEn, name_bn: parsed.data.nameBn })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
  if (error) return { error: fail('update category', error), values: formValues(form) }

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  return { message: 'Category saved' }
}

// useActionState passes (prev, formData) after the bound id; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function deleteCategory(categoryId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(categoryId)
  if (!id) return { error: CATEGORY_NOT_FOUND }

  const supabase = await createClient()
  const { count, error: countError } = await supabase
    .from('menu_items')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', id)
    .eq('restaurant_id', staff.restaurantId)
  if (countError) return { error: fail('count dishes', countError) }
  if ((count ?? 0) > 0) return { error: HAS_DISHES }

  const { error } = await supabase
    .from('menu_categories')
    .delete()
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
  // 23503: a dish was added in the meantime (the foreign key refuses the delete)
  if (error) return { error: error.code === '23503' ? HAS_DISHES : fail('delete category', error) }

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  return {}
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function moveCategory(categoryId: string, direction: Direction, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(categoryId)
  if (!id || !isDirection(direction)) return { error: CATEGORY_NOT_FOUND }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_categories')
    .select('id, sort')
    .eq('restaurant_id', staff.restaurantId)
    .order('sort')
    .order('created_at')
    .order('id')
  if (error) return { error: fail('read categories', error) }
  const order = moveInOrder(data.map((row) => row.id), id, direction)
  if (!order) return {} // already first or last

  const currentSort = new Map(data.map((row) => [row.id, row.sort]))
  const changed = order.map((rowId, sort) => ({ rowId, sort })).filter(({ rowId, sort }) => currentSort.get(rowId) !== sort)
  const results = await Promise.all(
    changed.map(({ rowId, sort }) =>
      supabase.from('menu_categories').update({ sort }).eq('id', rowId).eq('restaurant_id', staff.restaurantId),
    ),
  )
  const failed = results.find((result) => result.error)?.error
  if (failed) return { error: fail('reorder categories', failed) }
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  return {}
}

/** Add dish: the dish, its sizes/extras (the builder's JSON `groups` field) and an optional photo. */
export async function addDish(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const parsed = dishSchema.safeParse(formFields(form, DISH_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const dish = parsed.data
  const groups = parseGroupsField(formFields(form, ['groups']).groups)
  if (!groups.ok) return { error: groups.error, values: formValues(form) }

  // A chosen photo is checked before anything is created, so a wrong file loses nothing but the file.
  const file = form.get('photo')
  const hasPhoto = typeof file === 'object' && file !== null && file.size > 0
  const image = hasPhoto ? await readImage(file) : null
  if (image && !image.ok) return { error: image.error, values: formValues(form) }

  const supabase = await createClient()
  const { data: itemId, error } = await supabase.rpc('create_dish_with_options', {
    p_restaurant_id: staff.restaurantId,
    p_dish: {
      category_id: dish.categoryId,
      name_en: dish.nameEn,
      name_bn: dish.nameBn,
      description_en: dish.descriptionEn,
      description_bn: dish.descriptionBn,
      price: dish.price,
    },
    p_groups: groups.groups.map((group) => ({
      name_en: group.nameEn,
      name_bn: group.nameBn,
      min_select: group.minSelect,
      max_select: group.maxSelect,
      options: group.options.map((option) => ({
        name_en: option.nameEn,
        name_bn: option.nameBn,
        price_delta: option.priceDelta,
      })),
    })),
  })
  if (error) {
    // 23503: the category is not one of this restaurant's (composite foreign key)
    return {
      error: error.code === '23503' ? 'Pick a category' : (limitMessage(error) ?? fail('create dish', error)),
      values: formValues(form),
    }
  }

  const editor = `/app/menu/items/${itemId}`
  let photoProblem: string | null = null
  if (image?.ok) photoProblem = await saveNewDishPhoto(supabase, staff.restaurantId, itemId, image)

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  if (photoProblem) {
    return {
      message: `Added ${dish.nameEn}, but the photo didn't upload: ${photoProblem}`,
      next: { href: editor, label: `Add the photo to ${dish.nameEn}` },
    }
  }
  return {
    message: `Added ${dish.nameEn}`,
    next: { href: `${editor}#options`, label: `Add sizes, extras and a photo to ${dish.nameEn}` },
  }
}

/** Uploads a new dish's photo and links it; returns why it failed, or null. A failed link removes the object again. */
async function saveNewDishPhoto(
  supabase: Awaited<ReturnType<typeof createClient>>,
  restaurantId: string,
  itemId: string,
  image: ImageFile,
): Promise<string | null> {
  const uploaded = await uploadImage(supabase, restaurantId, 'items', image)
  if (!uploaded.ok) {
    return uploadRefusal(uploaded) ?? fail('upload dish photo', { message: uploaded.message })
  }
  const { error } = await supabase
    .from('menu_items')
    .update({ photo_path: uploaded.path })
    .eq('id', itemId)
    .eq('restaurant_id', restaurantId)
  if (error) {
    await removeImage(supabase, uploaded.path)
    return fail('save dish photo', error)
  }
  return null
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setDishAvailable(itemId: string, available: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id || typeof available !== 'boolean') return { error: DISH_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_items')
    .update({ available })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('set dish availability', error) }
  if (data.length === 0) return { error: DISH_NOT_FOUND }
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  return {}
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function moveDish(itemId: string, direction: Direction, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id || !isDirection(direction)) return { error: DISH_NOT_FOUND }

  const supabase = await createClient()
  const { data: dish, error: dishError } = await supabase
    .from('menu_items')
    .select('category_id')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (dishError) return { error: fail('read dish', dishError) }
  if (!dish) return { error: DISH_NOT_FOUND }

  const { data: siblings, error } = await supabase
    .from('menu_items')
    .select('id, sort')
    .eq('restaurant_id', staff.restaurantId)
    .eq('category_id', dish.category_id)
    .order('sort')
    .order('created_at')
    .order('id')
  if (error) return { error: fail('read dishes', error) }
  const order = moveInOrder(siblings.map((row) => row.id), id, direction)
  if (!order) return {} // already first or last

  const currentSort = new Map(siblings.map((row) => [row.id, row.sort]))
  const changed = order.map((rowId, sort) => ({ rowId, sort })).filter(({ rowId, sort }) => currentSort.get(rowId) !== sort)
  const results = await Promise.all(
    changed.map(({ rowId, sort }) =>
      supabase.from('menu_items').update({ sort }).eq('id', rowId).eq('restaurant_id', staff.restaurantId),
    ),
  )
  const failed = results.find((result) => result.error)?.error
  if (failed) return { error: fail('reorder dishes', failed) }
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  return {}
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function deleteDish(itemId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id) return { error: DISH_NOT_FOUND }
  const supabase = await createClient()
  // Option groups and options go with it (on delete cascade); the photo object is deleted after.
  const { data, error } = await supabase
    .from('menu_items')
    .delete()
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('photo_path')
  if (error) return { error: fail('delete dish', error) }
  if (data.length === 0) return { error: DISH_NOT_FOUND }
  const photo = data[0].photo_path
  if (photo) await removeImage(supabase, photo)
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  return {}
}
