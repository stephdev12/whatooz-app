import { supabaseAdmin } from '@/lib/supabase/admin'
import { isUserId } from '@/lib/format'

export interface Customer {
  id: string
  /** Their number, or their WhatsApp id while the number is hidden */
  phone: string
  name: string | null
  isNew: boolean
}
const FIELDS = 'id, phone, name, wa_user_id'
const quoted = (v: string) => `"${v.replace(/["\\]/g, '')}"`
const hasName = (c: { name: string | null; phone: string }) => Boolean(c.name && c.name !== c.phone && !isUserId(c.name))

/**
 * The contact behind a message, created on the first one. WhatsApp may give a number, an id, or both:
 * someone known by number stays the same contact on the day they hide it, and the other way round.
 */
export async function customerOf(organizationId: string, who: { phone: string; userId?: string | null; name?: string | null }, extra?: Record<string, unknown>): Promise<Customer> {
  const ids = [...new Set([who.phone, who.userId].filter((v): v is string => Boolean(v)))]
  const { data: found, error } = await supabaseAdmin
    .from('contacts')
    .select(FIELDS)
    .eq('organization_id', organizationId)
    .or([`phone.in.(${ids.map(quoted).join(',')})`, ...(who.userId ? [`wa_user_id.eq.${quoted(who.userId)}`] : [])].join(','))
    .order('created_at', { ascending: false })
  if (error) throw error

  const hidden = isUserId(who.phone)
  const known = found.find((c) => c.phone === who.phone) ?? found.find((c) => !isUserId(c.phone)) ?? found[0]
  if (!known) {
    const { data, error: failed } = await supabaseAdmin
      .from('contacts')
      .insert({ organization_id: organizationId, phone: who.phone, wa_user_id: who.userId ?? null, name: who.name ?? null, ...extra })
      .select(FIELDS)
      .single()
    if (failed) throw failed
    return { id: data.id, phone: data.phone, name: data.name, isNew: true }
  }

  const patch: Record<string, unknown> = { ...extra }
  if (who.userId && known.wa_user_id !== who.userId) patch.wa_user_id = who.userId
  if (who.name && !hasName(known)) patch.name = who.name
  // The number behind an id is now known
  const revealed = !hidden && isUserId(known.phone)
  if (revealed) patch.phone = who.phone
  if (Object.keys(patch).length) {
    const { error: failed } = await supabaseAdmin.from('contacts').update(patch).eq('id', known.id)
    if (failed) throw failed
  }
  const phone = revealed ? who.phone : known.phone
  // Conversations opened under the id follow the person
  const old = who.userId && !isUserId(phone) && found.some((c) => c.phone === who.userId)
  if (old) await supabaseAdmin.from('conversations').update({ contact_phone: phone, contact_id: known.id }).eq('organization_id', organizationId).eq('contact_phone', who.userId!)
  return { id: known.id, phone, name: (patch.name as string) ?? (hasName(known) ? known.name : null), isNew: false }
}

/** They changed their number, or WhatsApp gave them another id: contact and conversations follow. */
export async function moveCustomer(organizationId: string, change: { oldPhone?: string | null; oldUserId?: string | null; phone?: string | null; userId?: string | null }) {
  const old = [change.oldPhone, change.oldUserId, change.userId].filter((v): v is string => Boolean(v))
  if (!old.length) return
  const list = old.map(quoted).join(',')
  const { data: contact } = await supabaseAdmin
    .from('contacts')
    .select(FIELDS)
    .eq('organization_id', organizationId)
    .or(`phone.in.(${list}),wa_user_id.in.(${list})`)
    .limit(1)
    .maybeSingle()
  if (!contact) return
  // Without a new number, the known one no longer reaches them: the id does
  const phone = change.phone || change.userId || contact.phone
  await supabaseAdmin.from('contacts').update({ phone, wa_user_id: change.userId ?? contact.wa_user_id }).eq('id', contact.id)
  if (phone !== contact.phone) await supabaseAdmin.from('conversations').update({ contact_phone: phone }).eq('organization_id', organizationId).eq('contact_phone', contact.phone)
}
