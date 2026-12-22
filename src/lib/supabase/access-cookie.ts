// While an owner admin is inside a client's account, the browser holds two sign-ins: the admin's own (Supabase's
// default cookie) and the restaurant owner's, in this separate cookie. The staff app uses this one when it is there;
// the admin panel and the login pages always use the browser's own.

export const ADMIN_ACCESS_COOKIE = 'sd-admin-access'

/** True for the cookie itself and for the numbered pieces a long session is split into. */
export function isAdminAccessCookie(name: string): boolean {
  return name === ADMIN_ACCESS_COOKIE || /^sd-admin-access\.\d+$/.test(name)
}

// No maxAge: @supabase/ssr sets its own. What ends the access is the database, after 4 hours (admin_start_access).
export const ADMIN_ACCESS_COOKIE_OPTIONS = {
  name: ADMIN_ACCESS_COOKIE,
  path: '/',
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
} as const
