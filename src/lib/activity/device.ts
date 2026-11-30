/** Turns a raw User-Agent header into a short readable device label (never stored as raw UA). */
export function parseDevice(ua: string | null | undefined): string {
  if (!ua) return 'Unknown'
  const raw = ua.trim()
  if (!raw) return 'Unknown'

  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(raw) || (/Android/i.test(raw) && !/Mobile/i.test(raw))
  const isPhone = !isTablet && /iPhone|iPod|Mobile|Android|webOS|BlackBerry|Windows Phone/i.test(raw)
  const form = isTablet ? 'Tablet' : isPhone ? 'Phone' : 'Computer'

  let os = ''
  if (/iPhone|iPod/i.test(raw)) os = 'iPhone'
  else if (/iPad/i.test(raw)) os = 'iPad'
  else if (/Android/i.test(raw)) os = 'Android'
  else if (/Mac OS X|Macintosh/i.test(raw)) os = 'Mac'
  else if (/Windows/i.test(raw)) os = 'Windows'
  else if (/CrOS/i.test(raw)) os = 'Chromebook'
  else if (/Linux/i.test(raw)) os = 'Linux'

  let browser = ''
  if (/Edg\//i.test(raw)) browser = 'Edge'
  else if (/OPR\/|Opera/i.test(raw)) browser = 'Opera'
  else if (/Firefox\//i.test(raw)) browser = 'Firefox'
  else if (/Chrome\/|CriOS\//i.test(raw)) browser = 'Chrome'
  else if (/Safari\//i.test(raw) && !/Chrome|Chromium/i.test(raw)) browser = 'Safari'

  const base = os ? `${form} · ${os}` : form
  return (browser ? `${base} (${browser})` : base).slice(0, 80)
}
