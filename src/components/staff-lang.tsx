'use client'

import { createContext, useContext } from 'react'
import type { Lang } from '@/lib/i18n'
import { translateMessage } from '@/lib/i18n/staff/messages'

// The staff screens' language, kept apart from the dictionaries (staff-text.tsx) so that shared pieces such as
// FormMessage can follow it without pulling every staff text into the admin panel. Outside a provider: English.
export const StaffLangContext = createContext<Lang>('en')

export function StaffTextProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <StaffLangContext.Provider value={lang}>
      <div lang={lang} className="contents">
        {children}
      </div>
    </StaffLangContext.Provider>
  )
}

export function useStaffLang(): Lang {
  return useContext(StaffLangContext)
}

/** Server messages (English) in this screen's language. Outside staff screens: unchanged. */
export function useMessage(): (text: string) => string {
  const lang = useStaffLang()
  return (text) => translateMessage(lang, text)
}
