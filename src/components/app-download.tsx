import QRCode from 'qrcode'
import { DownloadIcon } from '@/components/icons'
import { HideInNativeApp } from '@/components/hide-in-native-app'
import { staffText } from '@/lib/i18n/staff'
import type { Lang } from '@/lib/i18n'
import { siteUrl } from '@/lib/site'

/** Built and signed by `npm run android:release` (mobile/README.md). */
const APK_PATH = '/downloads/servdeck.apk'

/** The Android app's download card: on the home page, the waiters' and kitchen's home, and the manager's settings. */
export async function AppDownload({ lang, className = '' }: { lang: Lang; className?: string }) {
  const t = staffText(lang).mobileApp
  const qr = await QRCode.toString(`${siteUrl().replace(/\/+$/, '')}${APK_PATH}`, { type: 'svg', margin: 0 })
  return (
    <HideInNativeApp>
      <section id="app" aria-labelledby="app-heading" className={`card flex items-center justify-between gap-6 p-4 sm:p-6 ${className}`}>
        <div className="min-w-0">
          <h2 id="app-heading" className="text-base font-semibold text-ink">{t.title}</h2>
          <p className="mt-0.5 text-sm text-muted">{t.hint}</p>
          <a href={APK_PATH} download className="btn mt-4">
            <DownloadIcon />
            {t.download}
          </a>
          <p className="mt-3 text-sm text-neutral-600">{t.steps}</p>
          <p className="mt-1 text-sm text-neutral-600">{t.iphone}</p>
        </div>
        <div className="hidden w-32 shrink-0 text-center lg:block">
          <div role="img" aria-label={t.qrAlt} dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="mt-2 text-xs text-muted">{t.scan}</p>
        </div>
      </section>
    </HideInNativeApp>
  )
}
