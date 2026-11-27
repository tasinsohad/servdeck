import 'server-only'

/**
 * Whether admins must enter an authenticator code. This is the ONLY place that reads ADMIN_REQUIRE_2FA.
 * Off unless the variable is exactly 'true'. Even when off, an admin who already has a verified authenticator is
 * still asked for the code (Supabase forces aal2 for some calls anyway). Set it to true in production.
 */
export function adminRequires2fa(): boolean {
  return process.env.ADMIN_REQUIRE_2FA === 'true'
}

/** Where the admin login goes after a correct password. */
export function afterPasswordPath(hasVerifiedFactor: boolean): '/admin' | '/admin/login/verify' | '/admin/enroll' {
  if (hasVerifiedFactor) return '/admin/login/verify'
  return adminRequires2fa() ? '/admin/enroll' : '/admin'
}
