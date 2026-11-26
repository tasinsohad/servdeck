import type { Metadata } from 'next'
import { Geist, Noto_Sans_Bengali } from 'next/font/google'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' })
const bengali = Noto_Sans_Bengali({ subsets: ['bengali'], variable: '--font-bengali' })

export const metadata: Metadata = {
  title: 'Servdeck',
  description: 'QR table ordering for restaurants',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        className={`${geist.variable} ${bengali.variable} antialiased`}
        style={{ fontFamily: 'var(--font-geist), var(--font-bengali), sans-serif' }}
      >
        {children}
      </body>
    </html>
  )
}
