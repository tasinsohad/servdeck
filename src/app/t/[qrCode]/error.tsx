'use client'

import { banglaEnabled } from '@/lib/languages'

export default function CustomerError({ retry }: { error: unknown; retry: () => void }) {
  // The guest's language isn't known here, so with Bangla on offer both languages show.
  const bangla = banglaEnabled()
  return (
    <main role="alert" className="mx-auto mt-10 max-w-md space-y-3 px-4 text-center">
      <h1 className="text-xl font-semibold">
        <span lang="en">Something went wrong</span>
        {bangla && <span className="block" lang="bn">কিছু একটা সমস্যা হয়েছে</span>}
      </h1>
      <p className="text-neutral-600">
        <span lang="en">Please try again.</span>
        {bangla && <> <span lang="bn">আবার চেষ্টা করুন।</span></>}
      </p>
      <button type="button" onClick={() => retry()} className="btn min-h-11">
        <span lang="en">Try again</span>
        {bangla && <>&nbsp;·&nbsp;<span lang="bn">আবার চেষ্টা করুন</span></>}
      </button>
    </main>
  )
}
