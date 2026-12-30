import { NextResponse } from 'next/server'
import { getSessionUser } from '@/lib/auth/guard'
import { validateTemplate } from '@/lib/templates/validator'

/** Checks an unsaved template (the id is ignored: "new" works too). */
export async function POST(request: Request) {
  if (!(await getSessionUser())) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const template = await request.json().catch(() => null)
  if (!template) return NextResponse.json({ error: 'Modèle illisible' }, { status: 400 })
  return NextResponse.json(validateTemplate(template))
}
