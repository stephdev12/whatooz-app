import { redirect } from 'next/navigation'

/** The figures now live on the home page. */
export default function AnalyticsPage() {
  redirect('/dashboard')
}
