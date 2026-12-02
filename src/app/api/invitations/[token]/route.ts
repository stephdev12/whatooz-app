import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/guard'
import { getInvitationByToken, acceptInvitation } from '@/lib/invitations'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ token: string }> }

/** GET — public preview of an invitation (the token itself is the secret). */
export async function GET(_req: Request, { params }: Ctx) {
  const { token } = await params
  const inv = await getInvitationByToken(token)
  if (!inv) return NextResponse.json({ error: 'Invitation introuvable' }, { status: 404 })
  const user = await getSessionUser()
  return NextResponse.json({
    invitation: inv,
    session: user ? { email: user.email, matches: user.email?.toLowerCase() === inv.email.toLowerCase() } : null,
  })
}

/** POST — accept the invitation with the logged-in account. */
export async function POST(_req: Request, { params }: Ctx) {
  const { token } = await params
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Connectez-vous pour accepter l’invitation' }, { status: 401 })
  const result = await acceptInvitation(token, user)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ success: true, organizationId: result.data.organizationId })
}
