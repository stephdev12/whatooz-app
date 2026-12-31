import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { deleteContacts, saveContacts, tagContacts } from '@/lib/contacts'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const Ids = z.array(z.string().uuid()).min(1).max(5000)
const Add = z.object({
  contacts: z.array(z.object({ phone: z.string().max(40), name: z.string().max(400).nullish(), email: z.string().max(400).nullish() })).min(1).max(5000),
  tag: z.string().trim().max(40).optional(),
})
const Tag = z.object({ ids: Ids, tag: z.string().trim().min(1).max(40), remove: z.boolean().default(false) })
const Remove = z.object({ ids: Ids, withConversations: z.boolean().default(false) })

async function handle<T>(request: Request, schema: z.ZodType<T>, minRole: 'AGENT' | 'MANAGER', work: (organizationId: string, body: T) => Promise<unknown>) {
  const g = await requireOrgMember(request, { minRole })
  if (!g.ok) return g.response
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Demande invalide' }, { status: 400 })
  try {
    return NextResponse.json(await work(g.ctx.orgId, parsed.data))
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 })
  }
}

/** Add or complete people, up to 5 000 at once */
export const POST = (request: Request) =>
  handle(request, Add, 'AGENT', async (org, b) => {
    const { added, updated, refused, ids } = await saveContacts(org, b.contacts, b.tag)
    return { added, updated, refused: refused.length, id: ids.length === 1 ? ids[0] : undefined }
  })
/** Label several people */
export const PATCH = (request: Request) => handle(request, Tag, 'AGENT', async (org, b) => ({ count: await tagContacts(org, b.ids, b.tag, !b.remove) }))
/** Remove several people */
export const DELETE = (request: Request) => handle(request, Remove, 'MANAGER', async (org, b) => ({ count: await deleteContacts(org, b.ids, b.withConversations) }))
