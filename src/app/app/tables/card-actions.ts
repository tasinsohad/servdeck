'use server'

import { fail, parseId } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { staffText } from '@/lib/i18n/staff'
import { renderCard } from '@/lib/qr/card'
import { cardInput } from '@/lib/qr/card-input'
import { cardFileName } from '@/lib/qr/download'
import { loadQrSettings, logoDataUri } from '@/lib/qr/settings-server'
import { showsPoweredBy } from '@/lib/qr/style'
import { counterUrl, tableUrl } from '@/lib/site'
import { requestSiteUrl } from '@/lib/site-server'
import { createClient } from '@/lib/supabase/server'

export type CardFile =
  | { ok: true; svg: string; fileName: string; widthMm: number; heightMm: number }
  | { ok: false; error: string }

type Staff = { restaurantId: string; lang: 'en' | 'bn' }

/** One card as a stand-alone SVG (logo inlined), with the saved design and the branding rule applied. */
export async function cardFile(staff: Staff, url: string, label: string): Promise<CardFile> {
  const settings = await loadQrSettings(staff.restaurantId)
  const logoHref = await logoDataUri(settings.logoPath)
  const card = renderCard(
    cardInput({ url, label, restaurantName: settings.restaurantName, logoHref, lang: staff.lang }),
    settings.style,
    showsPoweredBy(settings.style, settings.brandingRemovable),
  )
  return { ok: true, svg: card.svg, fileName: cardFileName(label), widthMm: card.widthMm, heightMm: card.heightMm }
}

/** A table's card for Download PNG / SVG (managers). */
export async function loadCardFile(tableId: string): Promise<CardFile> {
  const staff = await requireStaff(['manager'])
  const id = parseId(tableId)
  if (!id) return { ok: false, error: 'Table not found' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .select('label, qr_code')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (error) return { ok: false, error: fail('load table for card', error) }
  if (!data) return { ok: false, error: 'Table not found' }
  try {
    return await cardFile(staff, tableUrl(data.qr_code, await requestSiteUrl()), data.label)
  } catch (cause) {
    return { ok: false, error: fail('render card', cause as { message: string }) }
  }
}

/** Part 3's counter (takeaway) QR card for Download PNG / SVG (managers). */
export async function loadCounterCardFile(): Promise<CardFile> {
  const staff = await requireStaff(['manager'])
  try {
    const settings = await loadQrSettings(staff.restaurantId)
    if (!settings.counterCode) return { ok: false, error: 'Takeaway QR not found' }
    const label = staffText('en').tables.qr.counterLabel
    return await cardFile(staff, counterUrl(settings.counterCode, await requestSiteUrl()), label)
  } catch (cause) {
    return { ok: false, error: fail('render counter card', cause as { message: string }) }
  }
}
