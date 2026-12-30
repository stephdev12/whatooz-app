'use client'

import { useState } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { api } from '@/lib/api'
import { formatPhone } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { TemplatePicker } from './template-picker'
import type { Line } from './types'

/** First message to someone: WhatsApp only accepts an approved template. */
export function NewConversation({ organizationId, lines, open, onOpenChange, phone: initial = '', onStarted }: { organizationId: string; lines: Line[]; open: boolean; onOpenChange: (o: boolean) => void; phone?: string; onStarted: (conversationId: string) => void }) {
  const [phone, setPhone] = useState(initial)
  const [line, setLine] = useState('')
  const [sending, setSending] = useState(false)
  const digits = phone.replace(/\D/g, '').replace(/^00/, '')
  const valid = digits.length >= 10
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Nouvelle conversation" description="Pour un premier contact, WhatsApp demande un modèle approuvé.">
      <div className="space-y-4">
        <Field label="Numéro WhatsApp" hint={valid ? formatPhone(digits) : 'Avec l’indicatif du pays, par exemple 237 pour le Cameroun'}>
          <Input type="tel" autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="237 6 90 00 00 00" />
        </Field>
        {lines.length > 1 && (
          <Field label="Depuis">
            <Select value={line} onValueChange={setLine}>
              <option value="">Numéro principal</option>
              {lines.map((l) => <option key={l.phone_number_id} value={l.phone_number_id}>{l.phone_label || formatPhone(l.display_phone_number)}</option>)}
            </Select>
          </Field>
        )}
        {valid && (
          <div className="animate-in-up pt-1">
            <TemplatePicker
              organizationId={organizationId}
              sending={sending}
              onSend={async (t, variables) => {
                setSending(true)
                try {
                  const { conversationId } = await api('/api/whatsapp/send', organizationId, { body: { to: digits, type: 'template', templateName: t.name, languageCode: t.language, variables, phoneNumberId: line || undefined } })
                  play('send')
                  onStarted(conversationId)
                } catch (e: any) {
                  notify.failed(e.message)
                } finally {
                  setSending(false)
                }
              }}
            />
          </div>
        )}
      </div>
    </Dialog>
  )
}
