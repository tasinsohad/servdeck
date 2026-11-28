import { z } from 'zod'

// What the menu reader returns for a set of menu photos (structured output; every AI provider answers in this
// shape). No length or range rules here: the API's schema subset does not enforce them, and a long name or an odd
// choice count should reach the review screen to be fixed, not fail the whole import. Every field is required
// (nullable where it may be empty).

const source = z
  .enum(['printed', 'translated', 'transliterated'])
  .describe('printed = copied from the photo; translated or transliterated = you wrote it because the menu does not print it in this language')

const price = z.object({
  text: z.string().describe('The price exactly as printed, e.g. "৳ 250", "Tk. 1,200", "২৫০/-". Empty string when none is printed.'),
  taka: z.number().nullable().describe('Your reading of the price in taka as a number, e.g. 250 or 1200. null when you cannot read it.'),
  confidence: z
    .enum(['clear', 'unsure', 'unreadable'])
    .describe('clear = every digit is legible; unsure = you had to guess at least one digit; unreadable = no price can be read or none is printed'),
})

const names = {
  name_en: z.string(),
  name_en_source: source,
  name_bn: z.string(),
  name_bn_source: source,
}

export const extractedOptionSchema = z.object({
  ...names,
  extra_price: price.describe('The extra cost over the dish price; taka 0 when it costs nothing extra'),
})

export const extractedGroupSchema = z.object({
  ...names,
  min_choices: z.number().describe('0 when the customer may skip this group, 1 when they must pick'),
  max_choices: z.number().describe('How many options the customer may pick, usually 1'),
  options: z.array(extractedOptionSchema),
})

export const extractedDishSchema = z.object({
  ...names,
  description_en: z.string(),
  description_en_source: source,
  description_bn: z.string(),
  description_bn_source: source,
  price,
  option_groups: z.array(extractedGroupSchema),
})

export const extractedCategorySchema = z.object({ ...names, dishes: z.array(extractedDishSchema) })

export const extractedMenuSchema = z.object({
  is_menu: z.boolean().describe('false when the photos do not show a restaurant menu'),
  categories: z.array(extractedCategorySchema),
  notes: z.array(z.string()).describe('Short notes for the manager, in English, about anything you could not read'),
})

export type TextSource = z.infer<typeof source>
export type ExtractedPrice = z.infer<typeof price>
export type ExtractedOption = z.infer<typeof extractedOptionSchema>
export type ExtractedGroup = z.infer<typeof extractedGroupSchema>
export type ExtractedDish = z.infer<typeof extractedDishSchema>
export type ExtractedCategory = z.infer<typeof extractedCategorySchema>
export type ExtractedMenu = z.infer<typeof extractedMenuSchema>
