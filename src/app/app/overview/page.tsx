import { redirect } from 'next/navigation'

// Home is the overview for managers; this route stays so old links and bookmarks keep working.
export default function OverviewPage() {
  redirect('/app')
}
