import { supabaseAdmin } from '@/lib/supabase/admin'

/**
 * Resolves the WhatsApp number config to use for an organization (multi-number safe).
 * Priority: explicit phoneNumberId > the conversation's number > the org default number.
 */
export async function getWhatsAppConfig<T = any>(opts: {
  organizationId: string
  phoneNumberId?: string | null
  conversationId?: string | null
  select?: string
}): Promise<T | null> {
  const select = opts.select ?? '*'
  let phoneNumberId = opts.phoneNumberId ?? null

  if (!phoneNumberId && opts.conversationId) {
    const { data: conv } = await supabaseAdmin
      .from('conversations')
      .select('phone_number_id')
      .eq('id', opts.conversationId)
      .eq('organization_id', opts.organizationId)
      .maybeSingle()
    phoneNumberId = conv?.phone_number_id ?? null
  }

  if (phoneNumberId) {
    const { data } = await supabaseAdmin
      .from('whatsapp_config')
      .select(select)
      .eq('organization_id', opts.organizationId)
      .eq('phone_number_id', phoneNumberId)
      .maybeSingle()
    if (data) return data as T
  }

  const { data } = await supabaseAdmin
    .from('whatsapp_config')
    .select(select)
    .eq('organization_id', opts.organizationId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  return (data as T) ?? null
}
