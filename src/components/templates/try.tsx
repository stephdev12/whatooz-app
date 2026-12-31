'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FillTemplate, templateTitle, type ReadyTemplate } from '@/components/inbox/template-picker'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/ui/label'
import { useOrganization } from '@/hooks/use-organization'
import { api } from '@/lib/api'
import { addressOf } from '@/lib/format'
import { notify } from '@/lib/notify'
import { play } from '@/lib/sound'
import { componentsOf } from '@/lib/templates/compiler'
import type { TemplateRow } from '@/lib/templates/types'

const KEY = 'whatooz:try-phone'

/** Receives the approved template on one's own phone before a broadcast. */
export function TryTemplate({ template, organizationId, open, onOpenChange }: { template: TemplateRow; organizationId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const { activeOrganization } = useOrganization()
  const [phone, setPhone] = useState('')
  const [sending, setSending] = useState(false)
  useEffect(() => {
    if (open) setPhone(localStorage.getItem(KEY) ?? '')
  }, [open])
  const ready: ReadyTemplate = { id: template.id, name: template.name, title: template.definition_json?.title, language: template.language, category: template.category, components: componentsOf(template) }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Envoyer un essai" description={`« ${templateTitle(ready)} » arrive sur le téléphone de votre choix.`}>
      <FillTemplate
        template={ready}
        contactName={activeOrganization?.name}
        sending={sending}
        ready={addressOf(phone).length >= 8}
        onSend={async (t, variables) => {
          setSending(true)
          try {
            const { conversationId } = await api('/api/whatsapp/send', organizationId, { body: { type: 'template', to: phone, templateName: t.name, languageCode: t.language, variables } })
            localStorage.setItem(KEY, phone.trim())
            play('send')
            onOpenChange(false)
            notify.info('Essai envoyé', undefined, conversationId ? { label: 'Voir', onClick: () => router.push(`/dashboard/inbox?c=${conversationId}`) } : undefined)
          } catch (e: any) {
            notify.failed('Essai non envoyé', e.message)
          } finally {
            setSending(false)
          }
        }}
      >
        <Field label="Numéro WhatsApp" className="mb-5">
          <Input type="tel" inputMode="tel" autoComplete="tel" autoFocus placeholder="+237 6…" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </FillTemplate>
    </Dialog>
  )
}
