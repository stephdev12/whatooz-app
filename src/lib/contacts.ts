import { supabaseAdmin } from '@/lib/supabase/admin'

export interface ContactInput {
  phone: string
  name?: string | null
  email?: string | null
}
const PAGE = 200
const slices = <T,>(all: T[]) => Array.from({ length: Math.ceil(all.length / PAGE) }, (_, i) => all.slice(i * PAGE, (i + 1) * PAGE))

/** Adds people, or completes those already known. A number is never there twice. */
export async function saveContacts(organizationId: string, list: ContactInput[], tag?: string) {
  const clean = new Map<string, { phone: string; name?: string; email?: string }>()
  const refused: string[] = []
  for (const x of list) {
    const phone = String(x.phone ?? '').replace(/\D/g, '').replace(/^00/, '')
    if (phone.length < 8 || phone.length > 15) refused.push(String(x.phone ?? ''))
    else clean.set(phone, { phone, name: x.name?.trim().slice(0, 120) || undefined, email: x.email?.trim().slice(0, 200) || undefined })
  }
  const known = new Map<string, string>()
  for (const phones of slices([...clean.keys()])) {
    const { data, error } = await supabaseAdmin.from('contacts').select('id, phone').eq('organization_id', organizationId).in('phone', phones)
    if (error) throw new Error('Contacts non ajoutés')
    for (const k of data) known.set(k.phone, k.id)
  }
  const ids = [...known.values()]
  let added = 0
  for (const fresh of slices([...clean.values()].filter((x) => !known.has(x.phone)))) {
    const { data, error } = await supabaseAdmin
      .from('contacts')
      .insert(fresh.map((x) => ({ phone: x.phone, name: x.name ?? x.phone, email: x.email ?? null, organization_id: organizationId })))
      .select('id')
    if (error) throw new Error('Contacts non ajoutés')
    added += data.length
    ids.push(...data.map((d) => d.id))
  }
  for (const some of slices([...known])) {
    await Promise.all(
      some.flatMap(([phone, id]): PromiseLike<unknown>[] => {
        const { name, email } = clean.get(phone)!
        if (!name && !email) return []
        return [
          supabaseAdmin.from('contacts').update({ ...(name && { name }), ...(email && { email }) }).eq('id', id),
          // The conversation shows the same name
          ...(name ? [supabaseAdmin.from('conversations').update({ contact_name: name }).eq('organization_id', organizationId).eq('contact_phone', phone)] : []),
        ]
      })
    )
  }
  if (tag && ids.length) await tagContacts(organizationId, ids, tag, true)
  return { added, updated: known.size, refused, ids }
}

/** Puts a label on people, or takes it off. The label is created when it does not exist. */
export async function tagContacts(organizationId: string, ids: string[], name: string, add: boolean) {
  const owned: string[] = []
  for (const some of slices(ids)) {
    const { data } = await supabaseAdmin.from('contacts').select('id').eq('organization_id', organizationId).in('id', some)
    owned.push(...(data ?? []).map((d) => d.id))
  }
  if (!owned.length) throw new Error('Aucun de ces contacts n’existe')
  const { data: tags } = await supabaseAdmin.from('tags').select('id, name').eq('organization_id', organizationId)
  let tag = tags?.find((t) => t.name.toLowerCase() === name.trim().toLowerCase())
  if (!tag) {
    if (!add) throw new Error('Étiquette inconnue')
    const { data, error } = await supabaseAdmin.from('tags').insert({ organization_id: organizationId, name: name.trim().slice(0, 40), color: '#FE5105' }).select('id, name').single()
    if (error) throw new Error('Étiquette non créée')
    tag = data
  }
  for (const some of slices(owned)) {
    const { error } = add
      ? await supabaseAdmin.from('contact_tags').upsert(some.map((id) => ({ contact_id: id, tag_id: tag!.id })), { onConflict: 'contact_id,tag_id', ignoreDuplicates: true })
      : await supabaseAdmin.from('contact_tags').delete().eq('tag_id', tag.id).in('contact_id', some)
    if (error) throw new Error('Étiquettes non modifiées')
  }
  return owned.length
}

/** Removes people. Their conversations go with them only when asked: orders always stay. */
export async function deleteContacts(organizationId: string, ids: string[], withConversations: boolean) {
  let count = 0
  for (const some of slices(ids)) {
    const { data: owned } = await supabaseAdmin.from('contacts').select('id, phone').eq('organization_id', organizationId).in('id', some)
    if (!owned?.length) continue
    if (withConversations) {
      const { error } = await supabaseAdmin.from('conversations').delete().eq('organization_id', organizationId).in('contact_phone', owned.map((c) => c.phone))
      if (error) throw new Error('Suppression impossible')
    }
    const { error } = await supabaseAdmin.from('contacts').delete().eq('organization_id', organizationId).in('id', owned.map((c) => c.id))
    if (error) throw new Error('Suppression impossible')
    count += owned.length
  }
  return count
}
