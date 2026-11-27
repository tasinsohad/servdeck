import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { needsOptions } from '@/lib/menu/manager'
import { BookIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { AddCategoryAction } from './add-category-form'
import { AddDishAction } from './add-dish-form'
import { CategorySection, type DishOptionGroup } from './category-section'

export default async function MenuPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const [categories, dishes, groups] = await Promise.all([
    supabase
      .from('menu_categories')
      .select('id, name_en, name_bn')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
    supabase
      .from('menu_items')
      .select('id, category_id, name_en, description_en, photo_path, price, available')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('id'),
    // Every dish's sizes, extras etc. in one query, so the list shows the full configuration.
    supabase
      .from('option_groups')
      .select('id, item_id, name_en, min_select, max_select, options(name_en, price_delta, sort)')
      .eq('restaurant_id', staff.restaurantId)
      .order('sort')
      .order('created_at')
      .order('sort', { referencedTable: 'options' }),
  ])
  if (categories.error) throw categories.error
  if (dishes.error) throw dishes.error
  if (groups.error) throw groups.error
  const groupsByDish = new Map<string, DishOptionGroup[]>()
  for (const group of groups.data) {
    const list = groupsByDish.get(group.item_id) ?? []
    list.push({
      id: group.id,
      name_en: group.name_en,
      min_select: group.min_select,
      max_select: group.max_select,
      options: group.options,
    })
    groupsByDish.set(group.item_id, list)
  }

  return (
    <section className="max-w-5xl space-y-6">
      <PageHeader
        eyebrow="Setup"
        title="Menu"
        description="Customers see categories and dishes in this order. Add a Bangla name to show it when a customer switches to বাংলা."
        actions={
          <>
            {/* Room for a later "Import from photo" button. */}
            {categories.data.length === 0 && (
              <p id="add-dish-hint" className="text-sm text-muted">
                Add a category first
              </p>
            )}
            <AddCategoryAction variant="secondary" />
            <AddDishAction categories={categories.data} describedBy={categories.data.length === 0 ? 'add-dish-hint' : undefined} />
          </>
        }
      />
      {categories.data.length === 0 && (
        <div className="card">
          <EmptyState
            icon={<BookIcon className="h-5 w-5" />}
            action={<AddCategoryAction variant="primary" />}
          >
            No categories yet. Add a category, then add dishes to it.
          </EmptyState>
        </div>
      )}
      {categories.data.map((category, index) => (
        <CategorySection
          key={category.id}
          category={category}
          dishes={dishes.data
            .filter((dish) => dish.category_id === category.id)
            .map((dish) => {
              const dishGroups = groupsByDish.get(dish.id) ?? []
              return {
                ...dish,
                groups: dishGroups,
                // Same rule as the customer menu: each group's rules against how many options it has.
                needsOptions: needsOptions({
                  ...dish,
                  groups: dishGroups.map((g) => ({
                    minSelect: g.min_select,
                    maxSelect: g.max_select,
                    optionCount: g.options.length,
                  })),
                }),
              }
            })}
          isFirst={index === 0}
          isLast={index === categories.data.length - 1}
        />
      ))}
    </section>
  )
}
