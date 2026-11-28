import Link from 'next/link'
import { requireStaff } from '@/lib/auth/staff'
import { loadCachedStaffMenu } from '@/lib/app/cached-setup'
import { needsOptions } from '@/lib/menu/manager'
import { importQuotaSchema } from '@/lib/menu-import/status'
import { createClient } from '@/lib/supabase/server'
import { BookIcon, CameraIcon } from '@/components/icons'
import { EmptyState, PageHeader } from '@/components/page-header'
import { AddCategoryAction } from './add-category-form'
import { AddDishAction } from './add-dish-form'
import { CategorySection, type DishOptionGroup } from './category-section'

export default async function MenuPage() {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const [{ categories, dishes, groups }, quota] = await Promise.all([
    loadCachedStaffMenu(staff.restaurantId),
    // Both AI switches (Servdeck's and this restaurant's): "Import from photo" shows only while both are on.
    supabase.rpc('get_menu_import_quota', { p_restaurant_id: staff.restaurantId }),
  ])
  if (quota.error) console.error('read menu import quota failed', quota.error.code, quota.error.message)
  const canImport = importQuotaSchema.safeParse(quota.data).data?.enabled === true
  const groupsByDish = new Map<string, DishOptionGroup[]>()
  for (const group of groups) {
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
            {canImport && (
              <Link href="/app/menu/import" className="btn-secondary min-h-10">
                <CameraIcon />
                Import from photo
              </Link>
            )}
            {categories.length === 0 && (
              <p id="add-dish-hint" className="text-sm text-muted">
                Add a category first
              </p>
            )}
            <AddCategoryAction variant="secondary" />
            <AddDishAction categories={categories} describedBy={categories.length === 0 ? 'add-dish-hint' : undefined} />
          </>
        }
      />
      {categories.length === 0 && (
        <div className="card">
          <EmptyState
            icon={<BookIcon className="h-5 w-5" />}
            action={<AddCategoryAction variant="primary" />}
          >
            No categories yet. Add a category, then add dishes to it.
          </EmptyState>
        </div>
      )}
      {categories.map((category, index) => (
        <CategorySection
          key={category.id}
          category={category}
          dishes={dishes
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
          isLast={index === categories.length - 1}
        />
      ))}
    </section>
  )
}
