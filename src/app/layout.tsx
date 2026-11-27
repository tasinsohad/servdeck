import type { Metadata, Viewport } from 'next'
import { Inter, Noto_Sans_Bengali } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
// Bangla glyphs load only when Bangla text is on screen, so English pages don't download them up front.
const bengali = Noto_Sans_Bengali({ subsets: ['bengali'], variable: '--font-bengali', preload: false })

export const metadata: Metadata = {
  title: 'Servdeck',
  description: 'QR table ordering for restaurants',
  icons: { icon: '/icon.svg' },
}

export const viewport: Viewport = {
  themeColor: '#0F172A',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${bengali.variable} antialiased`}>{children}</body>
    </html>
  )
}
