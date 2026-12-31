import { supabaseAdmin } from '@/lib/supabase/admin'

export interface Turn {
  role: 'user' | 'assistant'
  text: string
}

/** Last messages of a conversation, as the model reads them (it must start with the customer). */
export async function readHistory(conversationId: string): Promise<{ history: Turn[]; lastInboundId?: string; lastInboundWamid?: string }> {
  const { data } = await supabaseAdmin
    .from('messages')
    .select('id, direction, content_text, wamid')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(20)
  const recent = data ?? []
  const history = [...recent]
    .reverse()
    .filter((m) => m.content_text)
    .map((m): Turn => ({ role: m.direction === 'inbound' ? 'user' : 'assistant', text: m.content_text }))
  while (history.length && history[0].role !== 'user') history.shift()
  const last = recent.find((m) => m.direction === 'inbound')
  return { history, lastInboundId: last?.id, lastInboundWamid: last?.wamid ?? undefined }
}
