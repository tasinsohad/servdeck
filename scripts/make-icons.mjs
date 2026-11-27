// Writes the Servdeck app icons — the white cloche-and-QR mark on an Ink square — as public/icon.svg and
// renders public/icon-192.png and public/icon-512.png from it with Playwright's Chromium (a dev dependency).
// The mark stays inside the middle 80%, so the 512 px icon also works as a maskable icon.
// Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Same geometry as src/components/logo.tsx and docs/design/logo/servdeck-app-icon.svg.
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#0F172A"/>
  <g transform="translate(96 94) scale(3.2)">
    <rect x="45" y="22" width="10" height="9" rx="3" fill="#FFFFFF"/>
    <path d="M16 64 C16 21, 84 21, 84 64 Z" fill="#FFFFFF"/>
    <rect x="10" y="69" width="80" height="10" rx="5" fill="#FFFFFF"/>
    <rect x="38" y="39" width="24" height="24" rx="4" fill="#0F172A"/>
    <rect x="41.5" y="42.5" width="17" height="17" rx="2.5" fill="#FFFFFF"/>
    <rect x="45" y="46" width="10" height="10" rx="1.5" fill="#0F172A"/>
    <rect x="47.5" y="48.5" width="5" height="5" rx="1" fill="#10B981"/>
  </g>
</svg>
`

writeFileSync(join(root, 'public', 'icon.svg'), SVG)

const browser = await chromium.launch()
try {
  for (const size of [192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.setContent(
      `<html><body style="margin:0">${SVG.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
    )
    await page.screenshot({ path: join(root, 'public', `icon-${size}.png`), omitBackground: false })
    await page.close()
  }
} finally {
  await browser.close()
}
console.log('wrote public/icon.svg, public/icon-192.png, public/icon-512.png')
