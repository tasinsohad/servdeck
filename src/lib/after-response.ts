import { after } from 'next/server'
import { onAmplify } from './host'

/** The longest a response waits for such work on Amplify. */
export const WAIT_LIMIT_MS = 5_000

/**
 * Short work nobody waits for (a push, a cleanup). Usually it runs once the response has gone out. Amplify offers no
 * way to keep the server awake after a response, so a push sent then could be lost: there the response waits for it,
 * up to WAIT_LIMIT_MS. Never throws because of the task.
 */
export async function runAfterResponse(task: () => Promise<unknown>): Promise<void> {
  if (!onAmplify()) {
    after(task)
    return
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      task(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, WAIT_LIMIT_MS)
      }),
    ])
  } catch (error) {
    console.error('work after a response failed', error instanceof Error ? error.name : typeof error)
  } finally {
    clearTimeout(timer)
  }
}
