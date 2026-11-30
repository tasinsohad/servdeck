import type { Lang } from '@/lib/i18n'
import { staffText } from '@/lib/i18n/staff'
import type { CardInput } from './card'

/** Part 3's counter (takeaway) QR, as the card needs it. */
export type CounterQr = { url: string; label: string }

/**
 * A card's input for the staff side (print view, designer, downloads). The default headline is printed in both
 * languages whatever the staff language is (guests read it); accessible names follow the staff language.
 */
export function cardInput(args: {
  url: string
  label: string
  restaurantName: string
  logoHref: string | null
  lang: Lang
}): CardInput {
  const t = staffText(args.lang)
  return {
    url: args.url,
    label: args.label,
    restaurantName: args.restaurantName,
    logoHref: args.logoHref,
    text: {
      scanEn: staffText('en').tables.cardScan,
      scanBn: staffText('bn').tables.cardScan,
      poweredBy: staffText('en').tables.cardPoweredBy,
    },
    a11y: { card: t.tables.qr.cardFor(args.label), qr: t.tables.qrFor(args.label), logo: t.common.logoAlt(args.restaurantName) },
  }
}
