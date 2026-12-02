import { supabaseAdmin } from '@/lib/supabase/admin'
import ShopClient from './shop-client'
import { notFound } from 'next/navigation'

export const revalidate = 60 // Revalidate cache every minute

// Only these columns are public. Never expose access_code or billing fields.
const PUBLIC_ORG_COLUMNS = 'id, name, slug, logo_url, theme_color, description'

export default async function ShopPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const supabase = supabaseAdmin

  const { data: org } = await supabase
    .from('organizations')
    .select(PUBLIC_ORG_COLUMNS)
    .eq('slug', slug)
    .maybeSingle()

  if (!org) {
    notFound()
  }

  const { data: products } = await supabase
    .from('products')
    .select('*')
    .eq('organization_id', org.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false })

  return (
    <ShopClient organization={org} initialProducts={products || []} />
  )
}
