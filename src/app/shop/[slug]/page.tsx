import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PaymentReturn } from '@/components/shop/payment-return'
import { Storefront } from '@/components/shop/storefront'
import { sellableProducts } from '@/lib/commerce/cart'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const revalidate = 60

type Props = { params: Promise<{ slug: string }> }

// Only these columns are public
const shopOf = cache(async (slug: string) => {
  const { data } = await supabaseAdmin.from('organizations').select('id, name, slug, logo_url, theme_color, description').eq('slug', slug).maybeSingle()
  return data
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shop = await shopOf((await params).slug)
  if (!shop) return {}
  const description = shop.description || `Commandez chez ${shop.name}.`
  return { title: shop.name, description, openGraph: { title: shop.name, description, type: 'website', images: shop.logo_url ? [shop.logo_url] : [] } }
}

export default async function ShopPage({ params }: Props) {
  const shop = await shopOf((await params).slug)
  if (!shop) notFound()
  const [{ data: products }, { data: number }] = await Promise.all([
    sellableProducts(shop.id).order('name').limit(500),
    supabaseAdmin.from('whatsapp_config').select('display_phone_number').eq('organization_id', shop.id).order('is_default', { ascending: false }).limit(1).maybeSingle(),
  ])
  return (
    <main className="min-h-dvh bg-background">
      <Storefront shop={{ ...shop, phone: number?.display_phone_number }} products={(products ?? []).map(({ id, name, description, price, currency, image_url }) => ({ id, name, description, price: Number(price), currency, image_url }))} />
      <PaymentReturn shopId={shop.id} shopName={shop.name} />
    </main>
  )
}
