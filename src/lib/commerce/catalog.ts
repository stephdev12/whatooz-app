import { supabaseAdmin } from '@/lib/supabase/admin'
import { getCatalogs, getProducts } from '@/lib/whatsapp/commerce'
import { getWhatsAppConfig } from '@/lib/whatsapp/config-resolver'
import { decrypt } from '@/lib/whatsapp/encryption'
import { parsePrice } from './price'

/** Copies the catalogs linked to the WhatsApp account. What was removed at Meta is removed here. */
export async function syncCatalogs(organizationId: string) {
  const config: any = await getWhatsAppConfig({ organizationId, select: 'waba_id, access_token_encrypted' })
  if (!config?.access_token_encrypted) throw new Error('Reliez d’abord un numéro WhatsApp dans les réglages.')
  const accessToken = decrypt(config.access_token_encrypted)
  const catalogs = await getCatalogs({ wabaId: config.waba_id, accessToken })
  const now = new Date().toISOString()
  let count = 0

  for (const catalog of catalogs) {
    const { data: saved, error } = await supabaseAdmin
      .from('meta_catalogs')
      .upsert({ organization_id: organizationId, meta_catalog_id: catalog.id, name: catalog.name, vertical: catalog.vertical, last_synced_at: now }, { onConflict: 'organization_id, meta_catalog_id' })
      .select('id')
      .single()
    if (error) throw new Error('Catalogue non enregistré')

    const rows = [...new Map((await getProducts({ catalogId: catalog.id, accessToken })).map((p) => [p.retailer_id, p])).values()].map((p) => ({
      organization_id: organizationId,
      catalog_id: saved.id,
      meta_product_id: p.id,
      retailer_id: p.retailer_id,
      name: p.name,
      description: p.description,
      price: parsePrice(p.price),
      currency: p.currency,
      image_url: p.image_url,
      availability: p.availability,
      url: p.url,
      raw_data: p,
      last_synced_at: now,
    }))
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await supabaseAdmin.from('meta_catalog_products').upsert(rows.slice(i, i + 500), { onConflict: 'catalog_id, retailer_id' })
      if (error) throw new Error('Produits non enregistrés')
    }
    await supabaseAdmin.from('meta_catalog_products').delete().eq('catalog_id', saved.id).lt('last_synced_at', now)
    count += rows.length
  }
  // Catalogs unlinked from the account
  await supabaseAdmin.from('meta_catalogs').delete().eq('organization_id', organizationId).lt('last_synced_at', now)
  return { catalogs: catalogs.length, products: count }
}
