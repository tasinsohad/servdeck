'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'

/**
 * The staff layout renders the "Set your password" screen instead of its children, so a redirect
 * issued by a deeper page is swallowed. This moves the browser back to /app so the URL matches
 * what is shown. (The pages and server actions themselves are already closed by requireStaff.)
 */
export function GateRedirect() {
  const pathname = usePathname()
  const router = useRouter()
  useEffect(() => {
    if (pathname !== '/app') router.replace('/app')
  }, [pathname, router])
  return null
}
