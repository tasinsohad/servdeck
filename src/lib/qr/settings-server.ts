import 'server-only'
import sharp from 'sharp'
import { publicImageUrl } from '@/lib/images'
import { createClient } from '@/lib/supabase/server'
import { parseQrStyle, type QrStyle } from './style'

export type QrSettings = {
  style: QrStyle
  brandingRemovable: boolean
  logoPath: string | null
  restaurantName: string
  /** Part 3's counter (takeaway) QR code, served on /p/<code>. */
  counterCode: string | null
}

/**
 * The restaurant's QR design, read as the signed-in staff member (column grants: qr_style from part 10,
 * qr_branding_removable from part 8, takeaway_qr_code from part 3). Callers authorize with requireStaff() first and pass staff.restaurantId.
 */
export async function loadQrSettings(restaurantId: string): Promise<QrSettings> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('restaurants')
    .select('name, logo_path, qr_style, qr_branding_removable, takeaway_qr_code')
    .eq('id', restaurantId)
    .single()
  if (error) throw error
  return {
    style: parseQrStyle(data.qr_style),
    brandingRemovable: data.qr_branding_removable === true,
    logoPath: data.logo_path,
    restaurantName: data.name,
    counterCode: data.takeaway_qr_code ?? null,
  }
}

/**
 * The logo as a 256 px PNG data: URI for downloaded cards: an SVG drawn as an image (the PNG export) loads no
 * outside files, and a downloaded SVG should stand alone. null when there is no logo or it cannot be read.
 */
export async function logoDataUri(logoPath: string | null): Promise<string | null> {
  if (!logoPath) return null
  try {
    const response = await fetch(publicImageUrl(logoPath))
    if (!response.ok) return null
    const png = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()
    return `data:image/png;base64,${png.toString('base64')}`
  } catch (error) {
    console.error('logo for QR card failed', (error as Error).message)
    return null
  }
}
