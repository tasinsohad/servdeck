/** A step that took longer than allowed (the Bluetooth printer stopped answering). */
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Timed out after ${ms} ms`)
    this.name = 'TimeoutError'
  }
}

/**
 * Settles with `work`, or rejects with a TimeoutError after `ms` (calling `onTimeout` first, to hang up). Whatever
 * `work` does after the timeout is ignored, its failure included.
 */
export function withTimeout<T>(work: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        onTimeout?.()
      } catch {
        // hanging up is best effort: the timeout is reported either way
      }
      reject(new TimeoutError(ms))
    }, ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}
