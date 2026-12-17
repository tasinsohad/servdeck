/**
 * Whether Bangla is offered anywhere in Servdeck: guest pages, staff screens, sign-in pages, menu fields and QR cards.
 * Off by default, so every screen is English only and no Bangla shows. Set NEXT_PUBLIC_BANGLA=1 (in the deployment's
 * environment, then rebuild) to offer Bangla again; English stays the default even then.
 *
 * Read on each call (not cached at import) so tests can switch it with vi.stubEnv. The literal
 * `process.env.NEXT_PUBLIC_BANGLA` is what Next inlines into browser code, so keep it written out in full.
 */
export function banglaEnabled(): boolean {
  return process.env.NEXT_PUBLIC_BANGLA === '1'
}
