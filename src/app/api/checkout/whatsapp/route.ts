import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { validateCart } from '@/lib/commerce/cart'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function POST(req: Request) {
  try {
    const { organization_id, items, customer } = await req.json()

    if (!organization_id || !items || items.length === 0 || !customer) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // 1. Server-side validation: prices from DB, products of this shop only, sane quantities
    const validation = await validateCart(organization_id, items)
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 })
    }
    const { validItems, totalAmount, currency } = validation.cart
    if (typeof customer?.phone !== 'string' || !/^\+?\d{8,15}$/.test(customer.phone.replace(/\s/g, ''))) {
      return NextResponse.json({ error: 'Numéro de téléphone invalide' }, { status: 400 })
    }

    // 2. Find or Create Contact for the customer
    let contactId = null
    const { data: existingContact } = await supabase
      .from('contacts')
      .select('id')
      .eq('organization_id', organization_id)
      .eq('phone', customer.phone)
      .single()

    if (existingContact) {
      contactId = existingContact.id
    } else {
      const { data: newContact, error: contactError } = await supabase
        .from('contacts')
        .insert({
          organization_id: organization_id,
          name: customer.name,
          phone: customer.phone,
          status: 'ACTIVE'
        })
        .select()
        .single()
      
      if (!contactError && newContact) {
        contactId = newContact.id
      }
    }

    // 3. Create the Order marked as PENDING_PAYMENT (or a distinct WhatsApp status)
    const { data: order, error: orderError } = await supabase
      .from('orders')
      .insert({
        organization_id,
        contact_id: contactId,
        total_amount: totalAmount,
        currency,
        status: 'PENDING_PAYMENT',
        payment_provider: 'whatsapp',
        metadata: { customer_email: customer.email, requested_via: 'whatsapp' }
      })
      .select()
      .single()

    if (orderError || !order) {
      throw new Error('Failed to create order')
    }

    // 4. Create Order Items
    const orderItemsToInsert = validItems.map((item: any) => ({
      order_id: order.id,
      product_id: item.product_id,
      quantity: item.quantity,
      unit_price: item.unit_price
    }))

    await supabase.from('order_items').insert(orderItemsToInsert)

    return NextResponse.json({ order_id: order.id, status: 'success' })
    
  } catch (error: any) {
    console.error('WhatsApp Checkout error:', error)
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 })
  }
}
