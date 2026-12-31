import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOrgMember } from '@/lib/auth/guard'
import { RECIPES } from '@/lib/automations/recipes'
import { AutomationError, Graph, createAutomation, getAutomation, listAutomations, updateAutomation, type Graph as GraphType } from '@/lib/automations/service'
import { buildGraph } from '@/lib/automations/steps'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

const answer = async (work: () => Promise<unknown>, status = 200) => {
  try {
    return NextResponse.json(await work(), { status })
  } catch (e: any) {
    if (e instanceof AutomationError) return NextResponse.json({ error: e.message, nodeId: e.nodeId }, { status: e.status })
    if (e instanceof z.ZodError) return NextResponse.json({ error: 'Contenu non valide' }, { status: 400 })
    console.error('[Automations]', e)
    return NextResponse.json({ error: 'Une erreur est survenue. Réessayez.' }, { status: 500 })
  }
}

/** GET — all, or one with ?id= */
export async function GET(request: NextRequest) {
  const g = await requireOrgMember(request)
  if (!g.ok) return g.response
  const id = request.nextUrl.searchParams.get('id')
  return answer(async () => {
    if (!id) return { automations: await listAutomations(g.ctx.orgId) }
    await getAutomation(g.ctx.orgId, id)
    return { automation: (await listAutomations(g.ctx.orgId)).find((a) => a.id === id) }
  })
}

/** POST — from a recipe, from a copy, or blank with its trigger. Always starts switched off. */
export async function POST(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  return answer(async () => {
    const body = z
      .union([z.object({ recipe: z.string() }), z.object({ copyOf: z.string().uuid() }), Graph.extend({ name: z.string().max(120) })])
      .parse(await request.json().catch(() => null))
    if ('recipe' in body) {
      const recipe = RECIPES.find((r) => r.id === body.recipe)
      if (!recipe) throw new AutomationError('Modèle inconnu', 404)
      const { nodes, edges } = buildGraph(recipe.trigger, recipe.steps)
      return { id: await createAutomation(g.ctx.orgId, { name: recipe.name, nodes, edges }) }
    }
    if ('copyOf' in body) {
      const source = (await listAutomations(g.ctx.orgId)).find((a) => a.id === body.copyOf)
      if (!source) throw new AutomationError('Automatisation introuvable', 404)
      return { id: await createAutomation(g.ctx.orgId, { name: `${source.name} (copie)`, nodes: source.nodes, edges: source.edges }) }
    }
    return { id: await createAutomation(g.ctx.orgId, body as unknown as { name: string } & GraphType) }
  }, 201)
}

const Patch = z.object({
  id: z.string().uuid(),
  name: z.string().max(120).optional(),
  graph: Graph.optional(),
  phoneNumberId: z.string().nullable().optional(),
  active: z.boolean().optional(),
  publish: z.boolean().optional(),
  discard: z.boolean().optional(),
})

export async function PATCH(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  return answer(async () => {
    const { id, graph, ...input } = Patch.parse(await request.json().catch(() => null))
    return { automation: await updateAutomation(g.ctx.orgId, id, { ...input, graph: graph as unknown as GraphType | undefined }) }
  })
}

export async function DELETE(request: NextRequest) {
  const g = await requireOrgMember(request, { minRole: 'MANAGER' })
  if (!g.ok) return g.response
  return answer(async () => {
    const id = z.string().uuid().parse(request.nextUrl.searchParams.get('id'))
    const { data } = await supabaseAdmin.from('automations').delete().eq('id', id).eq('organization_id', g.ctx.orgId).select('id')
    if (!data?.length) throw new AutomationError('Automatisation introuvable', 404)
    return { success: true }
  })
}
