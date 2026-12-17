import { describe, it, expect, beforeAll } from 'vitest'
import { bannerInk, headlines, renderCard, wrapText, type CardInput } from '@/lib/qr/card'
import { CARD_TEMPLATES, DEFAULT_QR_STYLE, type QrStyle } from '@/lib/qr/style'
import { decodeSvg, testLogo } from './helpers/qr-decode'

const URL = 'https://servdeck.app/t/0123456789abcdef0123456789abcdef'
const TEXT = { scanEn: 'Scan to order', scanBn: 'অর্ডার করতে স্ক্যান করুন', poweredBy: 'powered by Servdeck' }
let input: CardInput

beforeAll(async () => {
  input = {
    url: URL,
    label: 'T4',
    restaurantName: 'Dhaka Grill',
    logoHref: await testLogo(),
    text: TEXT,
    a11y: { card: 'Card for T4', qr: 'QR code for T4', logo: 'Dhaka Grill logo' },
  }
})

const card = (patch: Partial<QrStyle>, poweredBy = true) => renderCard(input, { ...DEFAULT_QR_STYLE, ...patch }, poweredBy)

describe('every template prints a code that reads back as the URL', () => {
  const cases = CARD_TEMPLATES.flatMap((template) =>
    (template === 'sticker' ? (['round', 'square'] as const) : (['round'] as const)).flatMap((stickerShape) =>
      [false, true].map((codeLogo) => ({ template, stickerShape, codeLogo })),
    ),
  )
  it.each(cases.map((c) => [`${c.template}/${c.stickerShape}/${c.codeLogo}`, c]))('%s', async (_name, patch) => {
    const { svg } = card({ ...patch, dots: 'rounded', eyes: 'round', dotColor: '#1e3a8a', eyeColor: '#b91c1c', background: '#fef3c7' })
    if (patch.template === 'tent') {
      // Both faces of the fold carry the code; the top one is upside down.
      expect(await decodeSvg(svg, 900, 'bottom')).toBe(URL)
      expect(await decodeSvg(svg, 900, 'top')).toBe(URL)
    } else {
      expect(await decodeSvg(svg, 900)).toBe(URL)
    }
  })
})

describe('card text', () => {
  it('classic is today\'s card: logo, name, label, both headlines, link, branding', () => {
    const { svg, widthMm } = card({ headlineLang: 'both' })
    expect(widthMm).toBe(90)
    for (const text of ['Dhaka Grill', '>T4<', 'Scan to order', 'অর্ডার করতে স্ক্যান করুন', URL, 'powered by Servdeck']) {
      expect(svg).toContain(text)
    }
    expect(svg).toContain('aria-label="Dhaka Grill logo"')
    expect(svg).toContain('role="img" aria-label="QR code for T4"')
  })
  it('shows a custom headline and own lines as typed, escaped', () => {
    const { svg } = card({ headlineMode: 'custom', headlineText: 'Order here', lines: ['Wi-Fi: Cafe-Guest', '<b>Ask</b> us'] })
    expect(svg).toContain('Order here')
    expect(svg).not.toContain('Scan to order')
    expect(svg).toContain('Wi-Fi: Cafe-Guest')
    expect(svg).toContain('&lt;b&gt;Ask&lt;/b&gt; us')
    expect(svg).not.toContain('<b>')
  })
  it('hides what is switched off', () => {
    const { svg } = card({ showName: false, showLogo: false, showLabel: false, showLink: false, headlineMode: 'none' }, false)
    for (const text of ['Dhaka Grill', '>T4<', 'Scan to order', URL, 'powered by Servdeck', 'Dhaka Grill logo']) {
      expect(svg).not.toContain(text)
    }
  })
  it('keeps the branding line on every template when it must stay', () => {
    for (const template of CARD_TEMPLATES) expect(card({ template }).svg, template).toContain('powered by Servdeck')
  })
  it('minimal shows only the code and the label (and the required branding)', () => {
    const { svg } = card({ template: 'minimal', lines: ['Wi-Fi: Cafe-Guest'] }, false)
    expect(svg).toContain('>T4<')
    for (const text of ['Dhaka Grill', 'Scan to order', 'Wi-Fi', URL]) expect(svg).not.toContain(text)
  })
  it('banner puts the headline in a coloured band, once', () => {
    const { svg } = card({ template: 'banner', accent: '#b91c1c', headlineMode: 'custom', headlineText: 'Order here' })
    expect(svg).toContain('fill="#b91c1c"')
    expect(svg.split('Order here')).toHaveLength(2)
    expect(bannerInk('#b91c1c')).toBe('#ffffff')
    expect(bannerInk('#fde68a')).toBe('#111111')
  })
  it('tent has the same face twice, one turned for the fold', () => {
    const { svg, heightMm } = card({ template: 'tent' })
    expect(svg.split('Dhaka Grill<')).toHaveLength(3)
    expect(svg).toContain('rotate(180')
    expect(heightMm).toBeGreaterThan(150)
  })
  it('stickers are 70 mm, round or square', () => {
    expect(card({ template: 'sticker', stickerShape: 'round' }).svg).toContain('<circle')
    const square = card({ template: 'sticker', stickerShape: 'square' })
    expect([square.widthMm, square.heightMm]).toEqual([70, 70])
  })
})

describe('headlines and wrapping', () => {
  it('picks the language', () => {
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineLang: 'en' }, TEXT)).toEqual(['Scan to order'])
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineLang: 'bn' }, TEXT)).toEqual(['অর্ডার করতে স্ক্যান করুন'])
    expect(headlines({ ...DEFAULT_QR_STYLE, headlineMode: 'none' }, TEXT)).toEqual([])
  })
  it('wraps on words and cuts long words', () => {
    expect(wrapText('Ask us about today\'s special', 12)).toEqual(['Ask us about', 'today\'s', 'special'])
    expect(wrapText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
    expect(wrapText('   ', 10)).toEqual([])
  })
})
