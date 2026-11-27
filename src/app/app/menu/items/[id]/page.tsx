import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { parseId } from '@/lib/actions'
import { publicImageUrl } from '@/lib/images'
import { DishForm } from './dish-form'
import { PhotoForm } from './photo-form'
import { AddGroupForm, GroupEditor, type GroupData, type OptionData } from './option-groups'

export default async function DishPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff(['manager'])
  const id = parseId((await params).id)
  if (!id) notFound()

  const supabase = await createClient()
  const [dish, categories, groups] = await Promise.all([
    supabase
      .from('menu_items')
      .select('id, category_id, name_en, name_bn, description_en, description_bn, price, photo_path')
      .eq('id', id)
      .eq('restaurant_id', staff.restaurantId)
      .maybeSingle(),
    supabase
      .from('menu_categories')
      .select('id, name_en')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
    supabase
      .from('option_groups')
      .select('id, name_en, name_bn, min_select, max_select')
      .eq('item_id', id)
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
  ])
  if (dish.error) throw dish.error
  if (categories.error) throw categories.error
  if (groups.error) throw groups.error
  if (!dish.data) notFound()
  const item = dish.data

  let options: (OptionData & { group_id: string })[] = []
  if (groups.data.length > 0) {
    const result = await supabase
      .from('options')
      .select('id, group_id, name_en, name_bn, price_delta')
      .in('group_id', groups.data.map((group) => group.id))
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id')
    if (result.error) throw result.error
    options = result.data
  }
  const groupsWithOptions: GroupData[] = groups.data.map((group) => ({
    ...group,
    options: options.filter((option) => option.group_id === group.id),
  }))

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <Link href="/app/menu" className="text-sm font-medium text-neutral-500 underline">Back to menu</Link>
        <h1 className="page-title mt-2">{item.name_en}</h1>
      </div>

      <section aria-labelledby="details-heading" className="card space-y-3 p-4 sm:p-6">
        <h2 id="details-heading" className="text-base font-semibold">Details</h2>
        <DishForm dish={item} categories={categories.data} />
      </section>

      <section aria-labelledby="photo-heading" className="card space-y-3 p-4 sm:p-6">
        <h2 id="photo-heading" className="text-base font-semibold">Photo</h2>
        <PhotoForm
          dishId={item.id}
          dishName={item.name_en}
          photoUrl={item.photo_path ? publicImageUrl(item.photo_path) : null}
        />
      </section>

      <section id="options" aria-labelledby="options-heading" className="card scroll-mt-6 space-y-4 p-4 sm:p-6">
        <h2 id="options-heading" className="text-base font-semibold">Options</h2>
        <p className="text-sm text-neutral-500">
          Group choices like Size (choose 1) or Extras (choose up to 3). Extra prices are added to the dish price.
        </p>
        {groupsWithOptions.map((group) => (
          <GroupEditor key={group.id} dishId={item.id} group={group} />
        ))}
        <AddGroupForm dishId={item.id} />
      </section>
    </div>
  )
}
