'use server'

import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, STAFF_MENU_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { firstIssue, formFields, formValues, type FormState } from '@/lib/forms'
import { fail, parseId } from '@/lib/actions'
import { readImage } from '@/lib/images'
import { removeImage, uploadImage } from '@/lib/storage'
import { uploadRefusal } from '@/lib/limits'
import {
  DISH_FIELDS,
  GROUP_FIELDS,
  OPTION_FIELDS,
  dishSchema,
  optionGroupSchema,
  optionSchema,
} from '@/lib/menu/schemas'

const MENU = '/app/menu'
const DISH_NOT_FOUND = 'Dish not found'
const GROUP_NOT_FOUND = 'Option group not found'
const OPTION_NOT_FOUND = 'Option not found'

function dishPath(itemId: string): string {
  return `/app/menu/items/${itemId}`
}

function revalidateDish(itemId: string) {
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(dishPath(itemId))
}

export async function updateDish(itemId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id) return { error: DISH_NOT_FOUND }
  const parsed = dishSchema.safeParse(formFields(form, DISH_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const dish = parsed.data

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_items')
    .update({
      category_id: dish.categoryId,
      name_en: dish.nameEn,
      name_bn: dish.nameBn,
      description_en: dish.descriptionEn,
      description_bn: dish.descriptionBn,
      price: dish.price,
    })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) {
    return { error: error.code === '23503' ? 'Pick a category' : fail('update dish', error), values: formValues(form) }
  }
  if (data.length === 0) return { error: DISH_NOT_FOUND }

  revalidateDish(id)
  revalidatePath(MENU)
  return { message: 'Dish saved' }
}

export async function uploadDishPhoto(itemId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id) return { error: DISH_NOT_FOUND }
  const image = await readImage(form.get('photo'))
  if (!image.ok) return { error: image.error }

  const supabase = await createClient()
  const { data: dish, error: readError } = await supabase
    .from('menu_items')
    .select('photo_path')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (readError) return { error: fail('read dish', readError) }
  if (!dish) return { error: DISH_NOT_FOUND }

  const uploaded = await uploadImage(supabase, staff.restaurantId, 'items', image)
  if (!uploaded.ok) {
    return {
      error: uploadRefusal(uploaded) ?? fail('upload dish photo', { message: uploaded.message }),
    }
  }

  const { data, error } = await supabase
    .from('menu_items')
    .update({ photo_path: uploaded.path })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error || data.length === 0) {
    await removeImage(supabase, uploaded.path)
    return { error: error ? fail('save dish photo', error) : DISH_NOT_FOUND }
  }
  if (dish.photo_path) await removeImage(supabase, dish.photo_path) // replaced: delete the old object

  revalidateDish(id)
  return { message: 'Photo saved' }
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function removeDishPhoto(itemId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id) return { error: DISH_NOT_FOUND }
  const supabase = await createClient()
  const { data: dish, error: readError } = await supabase
    .from('menu_items')
    .select('photo_path')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (readError) return { error: fail('read dish', readError) }
  if (!dish) return { error: DISH_NOT_FOUND }
  if (!dish.photo_path) return { message: 'Photo removed' } // already gone (another tab removed it)
  const { error } = await supabase
    .from('menu_items')
    .update({ photo_path: null })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
  if (error) return { error: fail('clear dish photo', error) }
  await removeImage(supabase, dish.photo_path)
  revalidateDish(id)
  return { message: 'Photo removed' }
}

export async function addOptionGroup(itemId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  if (!id) return { error: DISH_NOT_FOUND }
  const parsed = optionGroupSchema.safeParse(formFields(form, GROUP_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const group = parsed.data

  const supabase = await createClient()
  const { data: last, error: readError } = await supabase
    .from('option_groups')
    .select('sort')
    .eq('item_id', id)
    .eq('restaurant_id', staff.restaurantId)
    .order('sort', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (readError) return { error: fail('read option groups', readError), values: formValues(form) }

  const { error } = await supabase.from('option_groups').insert({
    restaurant_id: staff.restaurantId,
    item_id: id,
    name_en: group.nameEn,
    name_bn: group.nameBn,
    min_select: group.minSelect,
    max_select: group.maxSelect,
    sort: (last?.sort ?? -1) + 1,
  })
  if (error) {
    return { error: error.code === '23503' ? DISH_NOT_FOUND : fail('insert option group', error), values: formValues(form) }
  }

  revalidateDish(id)
  return { message: `Added ${group.nameEn}` }
}

export async function updateOptionGroup(
  itemId: string,
  groupId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  const gid = parseId(groupId)
  if (!id || !gid) return { error: GROUP_NOT_FOUND }
  const parsed = optionGroupSchema.safeParse(formFields(form, GROUP_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const group = parsed.data

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('option_groups')
    .update({ name_en: group.nameEn, name_bn: group.nameBn, min_select: group.minSelect, max_select: group.maxSelect })
    .eq('id', gid)
    .eq('item_id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('update option group', error), values: formValues(form) }
  if (data.length === 0) return { error: GROUP_NOT_FOUND }

  revalidateDish(id)
  return { message: 'Group saved' }
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function deleteOptionGroup(itemId: string, groupId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  const gid = parseId(groupId)
  if (!id || !gid) return { error: GROUP_NOT_FOUND }
  const supabase = await createClient()
  // Its options go with it (on delete cascade).
  const { data, error } = await supabase
    .from('option_groups')
    .delete()
    .eq('id', gid)
    .eq('item_id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('delete option group', error) }
  if (data.length === 0) return { error: GROUP_NOT_FOUND }
  revalidateDish(id)
  return { message: 'Group deleted' }
}

export async function addOption(itemId: string, groupId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  const gid = parseId(groupId)
  if (!id || !gid) return { error: GROUP_NOT_FOUND }
  const parsed = optionSchema.safeParse(formFields(form, OPTION_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const option = parsed.data

  const supabase = await createClient()
  const { data: last, error: readError } = await supabase
    .from('options')
    .select('sort')
    .eq('group_id', gid)
    .eq('restaurant_id', staff.restaurantId)
    .order('sort', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (readError) return { error: fail('read options', readError), values: formValues(form) }

  const { error } = await supabase.from('options').insert({
    restaurant_id: staff.restaurantId,
    group_id: gid,
    name_en: option.nameEn,
    name_bn: option.nameBn,
    price_delta: option.priceDelta,
    sort: (last?.sort ?? -1) + 1,
  })
  if (error) {
    return { error: error.code === '23503' ? GROUP_NOT_FOUND : fail('insert option', error), values: formValues(form) }
  }

  revalidateDish(id)
  return { message: `Added ${option.nameEn}` }
}

export async function updateOption(
  itemId: string,
  optionId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  const oid = parseId(optionId)
  if (!id || !oid) return { error: OPTION_NOT_FOUND }
  const parsed = optionSchema.safeParse(formFields(form, OPTION_FIELDS))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const option = parsed.data

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('options')
    .update({ name_en: option.nameEn, name_bn: option.nameBn, price_delta: option.priceDelta })
    .eq('id', oid)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('update option', error), values: formValues(form) }
  if (data.length === 0) return { error: OPTION_NOT_FOUND }

  revalidateDish(id)
  return { message: 'Option saved' }
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function deleteOption(itemId: string, optionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(itemId)
  const oid = parseId(optionId)
  if (!id || !oid) return { error: OPTION_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('options')
    .delete()
    .eq('id', oid)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('delete option', error) }
  if (data.length === 0) return { error: OPTION_NOT_FOUND }
  revalidateDish(id)
  return { message: 'Option deleted' }
}
