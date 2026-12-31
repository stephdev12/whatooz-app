import { formatPhone } from '@/lib/format'

export interface Tag {
  id: string
  name: string
  color: string
}
export interface Contact {
  id: string
  name: string | null
  phone: string
  email?: string | null
  created_at?: string
  marketing_opt_out?: boolean
  tags: Tag[]
}
export interface Conversation {
  id: string
  contact_id: string | null
  contact_phone: string
  contact_name: string | null
  status: 'open' | 'pending' | 'closed'
  last_message_text: string | null
  last_message_at: string | null
  last_customer_message_at: string | null
  unread_count: number
  has_replied: boolean | null
  assigned_user_id: string | null
  phone_number_id: string | null
  assistant_paused_until: string | null
  assistant_assigned: boolean
  contact: Contact | null
}
export interface Message {
  id: string
  conversation_id: string
  direction: 'inbound' | 'outbound'
  message_type: string
  content_text: string | null
  media_url: string | null
  media_caption?: string | null
  wamid: string | null
  status: string
  error_message?: string | null
  created_at: string
  edited_at?: string | null
  reaction?: string | null
  sent_by?: string | null
  sender_user_id?: string | null
  reply_to_message_id?: string | null
  context_wamid?: string | null
  quoted_content?: { id?: string; text?: string; type?: string } | null
  /** Shown before the server has answered */
  local?: { retry: () => void }
}
export interface Scheduled {
  id: string
  content_text: string
  send_at: string
  status: string
  error_message: string | null
}
export interface Member {
  user_id: string
  full_name: string | null
  email: string | null
  avatar_url?: string | null
  role?: string
}
export interface Line {
  phone_number_id: string
  phone_label: string | null
  display_phone_number: string | null
}

export const WINDOW_MS = 24 * 60 * 60 * 1000
export const windowEnd = (c: Pick<Conversation, 'last_customer_message_at'>) => (c.last_customer_message_at ? Date.parse(c.last_customer_message_at) + WINDOW_MS : 0)
export const isPaused = (c: Pick<Conversation, 'assistant_paused_until'>) => Boolean(c.assistant_paused_until && Date.parse(c.assistant_paused_until) > Date.now())
export const displayName = (c: Pick<Conversation, 'contact_name' | 'contact_phone'>) => (c.contact_name && c.contact_name !== c.contact_phone ? c.contact_name : formatPhone(c.contact_phone))
