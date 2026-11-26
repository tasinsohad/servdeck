'use client'

export default function CustomerError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main role="alert" className="mx-auto max-w-md space-y-3 p-6 text-center">
      <h1 className="text-xl font-semibold">
        <span lang="en">Something went wrong</span>
        <span className="block" lang="bn">কিছু একটা সমস্যা হয়েছে</span>
      </h1>
      <p className="text-neutral-600">
        <span lang="en">Please try again.</span> <span lang="bn">আবার চেষ্টা করুন।</span>
      </p>
      <button type="button" onClick={() => retry()} className="btn">
        <span lang="en">Try again</span>&nbsp;·&nbsp;<span lang="bn">আবার চেষ্টা করুন</span>
      </button>
    </main>
  )
}
