'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { LANG_COOKIE, type Lang } from '@/lib/i18n'

const ONE_YEAR = 60 * 60 * 24 * 365

type LangContextValue = { lang: Lang; setLang: (lang: Lang) => void }

const CustomerLangContext = createContext<LangContextValue | null>(null)

/** Holds the customer's active language in client state and persists it to the `lang` cookie without a server reload. */
export function CustomerLangProvider({ initialLang, children }: { initialLang: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang)

  function setLang(next: Lang) {
    if (next === lang) return
    setLangState(next)
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; SameSite=Lax`
  }

  return <CustomerLangContext.Provider value={{ lang, setLang }}>{children}</CustomerLangContext.Provider>
}

export function useCustomerLang(): LangContextValue | null {
  return useContext(CustomerLangContext)
}

export function CustomerMain({ fallbackLang, className, children }: { fallbackLang: Lang; className?: string; children: ReactNode }) {
  const ctx = useCustomerLang()
  return (
    <main lang={ctx?.lang ?? fallbackLang} className={className}>
      {children}
    </main>
  )
}
