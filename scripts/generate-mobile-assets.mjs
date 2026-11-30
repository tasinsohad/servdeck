/**
 * Generates Servdeck mobile launcher icons, splash screens, and native ringtone WAV assets
 * for Android and iOS using sharp + pure PCM audio synthesis.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const BACKGROUND = { r: 15, g: 23, b: 42, alpha: 1 } // #0F172A

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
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
</svg>`

const FOREGROUND_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <g transform="translate(128 128) scale(2.56)">
    <rect x="45" y="22" width="10" height="9" rx="3" fill="#FFFFFF"/>
    <path d="M16 64 C16 21, 84 21, 84 64 Z" fill="#FFFFFF"/>
    <rect x="10" y="69" width="80" height="10" rx="5" fill="#FFFFFF"/>
    <rect x="38" y="39" width="24" height="24" rx="4" fill="#0F172A"/>
    <rect x="41.5" y="42.5" width="17" height="17" rx="2.5" fill="#FFFFFF"/>
    <rect x="45" y="46" width="10" height="10" rx="1.5" fill="#0F172A"/>
    <rect x="47.5" y="48.5" width="5" height="5" rx="1" fill="#10B981"/>
  </g>
</svg>`

const ANDROID_DENSITIES = [
  { name: 'mdpi', launcher: 48, foreground: 108, port: [320, 480], land: [480, 320] },
  { name: 'hdpi', launcher: 72, foreground: 162, port: [480, 800], land: [800, 480] },
  { name: 'xhdpi', launcher: 96, foreground: 216, port: [720, 1280], land: [1280, 720] },
  { name: 'xxhdpi', launcher: 144, foreground: 324, port: [960, 1600], land: [1600, 960] },
  { name: 'xxxhdpi', launcher: 192, foreground: 432, port: [1280, 1920], land: [1920, 1280] },
]

async function renderRoundIcon(size) {
  const circle = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#000"/></svg>`,
  )
  return sharp(Buffer.from(ICON_SVG))
    .resize(size, size)
    .composite([{ input: circle, blend: 'dest-in' }])
    .png()
    .toBuffer()
}

async function renderSplash(width, height) {
  const logoSize = Math.round(Math.min(width, height) * 0.28)
  const mark = await sharp(Buffer.from(ICON_SVG)).resize(logoSize, logoSize).png().toBuffer()
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: BACKGROUND,
    },
  })
    .composite([{ input: mark, gravity: 'center' }])
    .png()
    .toBuffer()
}

function buildRingtoneWav() {
  const sampleRate = 44100
  const durationSec = 2.4
  const totalSamples = Math.round(sampleRate * durationSec)
  const pcm = Buffer.alloc(totalSamples * 2)

  // Two clear dual-tone ring bursts matching Servdeck web ringer (880 Hz + 1108.73 Hz + soft shimmer)
  const bursts = [
    { start: 0.0, end: 0.38 },
    { start: 0.54, end: 0.92 },
  ]

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate
    let env = 0
    for (const burst of bursts) {
      if (t >= burst.start && t <= burst.end) {
        const local = t - burst.start
        const len = burst.end - burst.start
        const attack = Math.min(1, local / 0.015)
        const release = Math.min(1, (len - local) / 0.025)
        env = attack * release
        break
      }
    }
    const sample =
      env *
      (0.45 * Math.sin(2 * Math.PI * 880 * t) +
        0.35 * Math.sin(2 * Math.PI * 1108.73 * t) +
        0.15 * Math.sin(2 * Math.PI * 1760 * t))
    const int16 = Math.max(-32767, Math.min(32767, Math.round(sample * 29000)))
    pcm.writeInt16LE(int16, i * 2)
  }

  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16) // PCM chunk size
  header.writeUInt16LE(1, 20) // PCM format
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28) // byte rate
  header.writeUInt16LE(2, 32) // block align
  header.writeUInt16LE(16, 34) // bits per sample
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

async function main() {
  const androidRes = join(root, 'android', 'app', 'src', 'main', 'res')
  for (const d of ANDROID_DENSITIES) {
    const mipmapDir = join(androidRes, `mipmap-${d.name}`)
    mkdirSync(mipmapDir, { recursive: true })
    writeFileSync(join(mipmapDir, 'ic_launcher.png'), await sharp(Buffer.from(ICON_SVG)).resize(d.launcher, d.launcher).png().toBuffer())
    writeFileSync(join(mipmapDir, 'ic_launcher_round.png'), await renderRoundIcon(d.launcher))
    writeFileSync(
      join(mipmapDir, 'ic_launcher_foreground.png'),
      await sharp(Buffer.from(FOREGROUND_SVG)).resize(d.foreground, d.foreground).png().toBuffer(),
    )

    const portDir = join(androidRes, `drawable-port-${d.name}`)
    const landDir = join(androidRes, `drawable-land-${d.name}`)
    mkdirSync(portDir, { recursive: true })
    mkdirSync(landDir, { recursive: true })
    writeFileSync(join(portDir, 'splash.png'), await renderSplash(d.port[0], d.port[1]))
    writeFileSync(join(landDir, 'splash.png'), await renderSplash(d.land[0], d.land[1]))
  }

  writeFileSync(join(androidRes, 'drawable', 'splash.png'), await renderSplash(480, 320))
  mkdirSync(join(androidRes, 'raw'), { recursive: true })
  const wav = buildRingtoneWav()
  writeFileSync(join(androidRes, 'raw', 'servdeck_ring.wav'), wav)

  const iosApp = join(root, 'ios', 'App', 'App')
  const iosIconDir = join(iosApp, 'Assets.xcassets', 'AppIcon.appiconset')
  const iosSplashDir = join(iosApp, 'Assets.xcassets', 'Splash.imageset')
  writeFileSync(join(iosIconDir, 'AppIcon-512@2x.png'), await sharp(Buffer.from(ICON_SVG)).resize(1024, 1024).png().toBuffer())
  const iosSplash = await renderSplash(2732, 2732)
  writeFileSync(join(iosSplashDir, 'splash-2732x2732.png'), iosSplash)
  writeFileSync(join(iosSplashDir, 'splash-2732x2732-1.png'), iosSplash)
  writeFileSync(join(iosSplashDir, 'splash-2732x2732-2.png'), iosSplash)
  writeFileSync(join(iosApp, 'servdeck_ring.wav'), wav)

  console.log('Generated Android & iOS icons, splashes, and servdeck_ring.wav')
}

await main()
