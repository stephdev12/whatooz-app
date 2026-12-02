import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { validateCart } from '@/lib/commerce/cart'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function POST(req: Request) {
  try {
    const { organization_id, items, customer, return_url } = await req.json()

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

    // 3. Create the Order
    const { data: order, error: orderError } = await supabase
      .from('orders')
      .insert({
        organization_id,
        contact_id: contactId,
        total_amount: totalAmount,
        currency,
        status: 'PENDING_PAYMENT',
        payment_provider: 'saspay',
        metadata: { customer_email: customer.email }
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

    // 5. Call SasPay API
    // Ensure you have SASPAY_API_KEY in your .env.local
    const saspayResponse = await fetch('https://api.saspay.me/api/v1/checkout-sessions/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.SASPAY_API_KEY || 'sk_test_mock_key'}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: totalAmount.toString(),
        currency,
        description: `Commande sur Whatooz - ${organization_id}`,
        customer_email: customer.email || 'customer@example.com',
        customer_name: customer.name,
        customer_phone: customer.phone,
        return_url: return_url || `${process.env.NEXT_PUBLIC_SITE_URL}/shop`,
        metadata: { order_id: order.id }
      })
    })

    const saspayData = await saspayResponse.json()

    if (!saspayResponse.ok) {
      console.error('SasPay API Error:', saspayData)
      // Even if SasPay fails, we created the order, but we can't redirect to payment
      return NextResponse.json({ error: 'Payment gateway error', details: saspayData }, { status: 500 })
    }

    // Update order with payment reference
    const saspayId = saspayData.data?.id || saspayData.id;
    const saspayUrl = saspayData.data?.checkout_url || saspayData.checkout_url;

    await supabase
      .from('orders')
      .update({ 
        payment_reference: saspayId,
        saspay_checkout_url: saspayUrl 
      })
      .eq('id', order.id)

    return NextResponse.json({ checkout_url: saspayUrl, order_id: order.id })
    
  } catch (error: any) {
    console.error('Checkout error:', error)
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 })
  }
}
