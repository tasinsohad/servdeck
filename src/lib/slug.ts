export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return slug || 'restaurant'
}

export function makeRestaurantSlug(name: string, suffix: string = crypto.randomUUID().slice(0, 6)): string {
  return `${slugify(name)}-${suffix}`
}
