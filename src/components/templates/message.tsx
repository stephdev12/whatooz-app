import { ExternalLink } from 'lucide-react'
import { Icon, type IconName } from '@/components/ui/icon'
import { format } from '@/components/inbox/text'
import { templateFields, valueOf, type Filling, type Person } from '@/lib/templates/fill'
import { cn } from '@/lib/utils'

const BUTTON_ICON: Record<string, IconName> = { QUICK_REPLY: 'reply', PHONE_NUMBER: 'phone', FLOW: 'form', COPY_CODE: 'copy', COUPON_CODE: 'copy' }
const isUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\//.test(v)

function Media({ format: kind, src, className }: { format: string; src?: string; className?: string }) {
  if (src && kind === 'IMAGE') return <img src={src} alt="" className={cn('w-full object-cover', className)} />
  if (src && kind === 'VIDEO') return <video src={src} muted playsInline preload="metadata" className={cn('w-full bg-black object-cover', className)} />
  return (
    <div className={cn('flex w-full items-center justify-center bg-foreground/6 text-muted-foreground', className)}>
      <Icon name={({ VIDEO: 'video', DOCUMENT: 'file', LOCATION: 'location' } as Record<string, IconName>)[kind] ?? 'image'} size={30} />
    </div>
  )
}
const Buttons = ({ buttons }: { buttons: any[] }) => (
  <div>
    {buttons.map((b, i) => (
      <p key={i} className="flex h-10 items-center justify-center gap-1.5 truncate border-t border-foreground/8 px-3 text-[14px] font-medium text-[var(--tone-blue)]">
        {b.type === 'URL' ? <ExternalLink className="size-3.5" /> : <Icon name={BUTTON_ICON[b.type] ?? 'reply'} size={15} />}
        {b.type === 'COPY_CODE' ? 'Copier le code' : b.text}
      </p>
    ))}
  </div>
)

/** A template as the customer receives it, filled in for one person. */
export function TemplateMessage({ components, filling = {}, person, organization = '', className }: { components: any[]; filling?: Filling; person?: Person; organization?: string; className?: string }) {
  const part = (type: string) => components.find((c) => c.type?.toUpperCase() === type)
  const [header, body, footer, buttons, carousel] = ['HEADER', 'BODY', 'FOOTER', 'BUTTONS', 'CAROUSEL'].map(part)
  const fields = new Map(templateFields(components).map((f) => [f.key, f]))
  const words = (text: string | undefined, prefix: string) => {
    let n = 0
    return (text ?? '').split(/(\{\{\s*[\w-]+\s*\}\})/).map((piece, i) => {
      if (!piece.startsWith('{{')) return <span key={i}>{format(piece)}</span>
      const key = `${prefix}${++n}`
      const f = filling[key]
      const said = f ? valueOf(f, person ?? { name: f.source?.startsWith('contact') ? fields.get(key)?.example : '' }, organization) : ''
      // Not filled in yet: its name, set apart
      return said ? <span key={i}>{said}</span> : <span key={i} className="rounded-md bg-accent px-1.5 text-[0.93em] font-medium text-accent-foreground">{fields.get(key)?.label ?? '…'}</span>
    })
  }
  const file = (c: any, key: string) => [filling[key]?.customText, c.example?.header_url?.[0], c.example?.header_handle?.[0]].find(isUrl)

  return (
    <div className={cn('text-[14.5px] leading-[1.45]', className)}>
      <div className="overflow-hidden rounded-[20px] rounded-br-[7px] bg-bubble-out">
        {header && header.format !== 'TEXT' && <div className="p-1 pb-0"><Media format={header.format} src={file(header, 'header_media_url')} className="h-40 rounded-2xl" /></div>}
        <div className="px-3.5 py-2.5">
          {header?.format === 'TEXT' && <p className="mb-1 font-semibold">{words(header.text, 'header_')}</p>}
          <p className="whitespace-pre-wrap break-words">{body?.text ? words(body.text, 'body_') : <span className="text-muted-foreground">Votre message</span>}</p>
          {footer?.text && <p className="mt-1.5 text-[12.5px] text-muted-foreground">{footer.text}</p>}
        </div>
        {buttons && <Buttons buttons={buttons.buttons ?? []} />}
      </div>
      {carousel && (
        <div className="no-scrollbar mt-1.5 flex gap-1.5 overflow-x-auto">
          {carousel.products?.map((p: any) => (
            <div key={p.retailerId} className="w-40 shrink-0 overflow-hidden rounded-[18px] bg-bubble-out">
              <Media format="IMAGE" src={p.imageUrl} className="h-36" />
              <p className="truncate px-3 pt-2 text-[13.5px] font-medium">{p.name}</p>
              <p className="px-3 pb-2 text-[12.5px] text-muted-foreground">{p.price}</p>
              <Buttons buttons={[{ type: 'SPM', text: 'Voir' }]} />
            </div>
          ))}
          {!carousel.products && carousel.cards.map((card: any, i: number) => {
            const find = (type: string) => card.components.find((c: any) => c.type?.toUpperCase() === type)
            const media = find('HEADER')
            return (
              <div key={i} className="w-48 shrink-0 overflow-hidden rounded-[18px] bg-bubble-out">
                {media && <Media format={media.format} src={file(media, `card_${i}_media_url`)} className="h-40" />}
                {find('BODY')?.text && <p className="px-3 py-2 text-[13.5px]">{words(find('BODY').text, `card_${i}_body_`)}</p>}
                {find('BUTTONS') && <Buttons buttons={find('BUTTONS').buttons ?? []} />}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
