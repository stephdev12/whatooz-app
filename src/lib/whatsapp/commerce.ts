import { META_API_BASE } from './config'
import { throwMetaError } from './meta-api'

export interface MetaCatalog {
  id: string
  name: string
  vertical: string
  product_count?: number
}

export interface MetaProduct {
  id: string
  retailer_id: string
  name: string
  description: string
  price: string
  currency: string
  image_url: string
  availability: string
  url: string
}

/**
 * Retrieves the catalogs owned by the business.
 */
export async function getCatalogs(args: {
  wabaId: string
  accessToken: string
}): Promise<MetaCatalog[]> {
  const { wabaId, accessToken } = args
  const url = `${META_API_BASE}/${wabaId}/product_catalogs?fields=id,name,vertical,product_count`
  
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  
  if (!response.ok) {
    await throwMetaError(response, 'Failed to fetch catalogs from Meta')
  }
  
  const data = await response.json()
  return data.data || []
}

/** Every product of a catalog, page after page. */
export async function getProducts({ catalogId, accessToken }: { catalogId: string; accessToken: string }): Promise<MetaProduct[]> {
  const products: MetaProduct[] = []
  let after = ''
  do {
    const query = new URLSearchParams({ fields: 'id,retailer_id,name,description,price,currency,image_url,availability,url', limit: '200', ...(after && { after }) })
    const response = await fetch(`${META_API_BASE}/${catalogId}/products?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } })
    if (!response.ok) await throwMetaError(response, 'Produits indisponibles chez Meta')
    const { data, paging } = await response.json()
    products.push(...(data ?? []))
    after = paging?.next ? paging.cursors?.after : ''
  } while (after && products.length < 10_000)
  return products
}
