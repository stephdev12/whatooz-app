import { Landing } from '@/components/landing/landing'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const { data } = await (await createClient()).auth.getUser()
  return <Landing signedIn={Boolean(data.user)} />
}
