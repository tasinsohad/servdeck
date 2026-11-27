import { cleanupAdminLeftovers } from './admin-helpers'

// Playwright globalSetup: a crashed admin run must not leave test admins or closed sign-ups behind.
export default async function globalSetup() {
  try {
    await cleanupAdminLeftovers()
  } catch (error) {
    console.error('admin e2e cleanup failed (continuing)', error instanceof Error ? error.message : error)
  }
}
