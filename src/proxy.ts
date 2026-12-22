import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { parseId } from '@/lib/actions'
import { GUEST_DEVICE_COOKIE } from '@/lib/orders/guest-device'
import { ADMIN_ACCESS_COOKIE_OPTIONS, isAdminAccessCookie } from '@/lib/supabase/access-cookie'

const GUEST_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

const REFRESH_LEEWAY_SECONDS = 120
const AUTH_COOKIE = /^(?:sb-.*-auth-token|sd-admin-access)(?:\.(\d+))?$/

type RequestCookie = { name: string; value: string }

/**
 * Checks whether the Supabase session cookie is still well within its expiry window.
 * Middleware only exists to refresh expiring auth cookies (Server Components verify claims
 * and DB session state themselves), so avoiding Auth HTTP calls on fresh tokens cuts every
 * navigation and prefetch by a full round-trip.
 */
function hasFreshSessionCookie(cookies: RequestCookie[]): boolean {
  const chunks: { index: number; value: string }[] = []
  let single: string | null = null
  for (const cookie of cookies) {
    const match = AUTH_COOKIE.exec(cookie.name)
    if (!match) continue
    if (match[1] === undefined) single = cookie.value
    else chunks.push({ index: Number(match[1]), value: cookie.value })
  }

  let raw = single
  if (!raw && chunks.length > 0) {
    chunks.sort((a, b) => a.index - b.index)
    if (chunks.some((chunk, i) => chunk.index !== i)) return false
    raw = chunks.map((chunk) => chunk.value).join('')
  }
  if (!raw) return false

  try {
    const text = raw.startsWith('base64-')
      ? Buffer.from(raw.slice(7).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
      : raw
    const session = JSON.parse(text) as { expires_at?: unknown }
    return typeof session.expires_at === 'number' && session.expires_at > Math.floor(Date.now() / 1000) + REFRESH_LEEWAY_SECONDS
  } catch {
    return false
  }
}

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith('/t/')) {
    const existing = parseId(request.cookies.get(GUEST_DEVICE_COOKIE)?.value)
    if (existing) return NextResponse.next({ request })
    const created = crypto.randomUUID()
    request.cookies.set(GUEST_DEVICE_COOKIE, created)
    const response = NextResponse.next({ request })
    response.cookies.set(GUEST_DEVICE_COOKIE, created, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: GUEST_COOKIE_MAX_AGE,
      secure: process.env.NODE_ENV === 'production',
    })
    return response
  }

  // Two sign-ins can live side by side: the browser's own, and a client's account an admin opened. Each refreshes alone.
  const cookies = request.cookies.getAll()
  const own = cookies.filter((cookie) => cookie.name.startsWith('sb-'))
  const opened = cookies.filter((cookie) => isAdminAccessCookie(cookie.name))
  const stale = [
    ...(own.length > 0 && !hasFreshSessionCookie(own) ? [undefined] : []),
    ...(opened.length > 0 && !hasFreshSessionCookie(opened) ? [ADMIN_ACCESS_COOKIE_OPTIONS] : []),
  ]
  if (stale.length === 0) return NextResponse.next({ request })

  const changed = new Map<string, Parameters<NextResponse['cookies']['set']>>()
  for (const cookieOptions of stale) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        ...(cookieOptions ? { cookieOptions } : {}),
        cookies: {
          getAll() {
            return request.cookies.getAll()
          },
          setAll(cookiesToSet) {
            for (const { name, value, options } of cookiesToSet) {
              request.cookies.set(name, value)
              changed.set(name, [name, value, options])
            }
          },
        },
      },
    )
    await supabase.auth.getClaims()
  }
  const response = NextResponse.next({ request })
  for (const cookie of changed.values()) response.cookies.set(...cookie)
  return response
}

export const config = {
  matcher: ['/t/:path*', '/app/:path*', '/login', '/signup', '/suspended', '/admin/:path*', '/auth/:path*'],
}
