import { randomUUID } from 'crypto'
import { z } from 'zod'
import type { BuilderEdge, BuilderNode, TriggerType } from '@/components/automations/builder/types'
import { arrange, choicesOf, newChoice } from './blocks'

/**
 * Short written form of an automation, for AI connections: a trigger and a list of steps.
 * A step continues with the next one in the list unless `suite` names another step.
 */
export const TRIGGERS: Record<string, TriggerType> = {
  mot_cle: 'keyword',
  premier_message: 'first_message',
  formulaire_rempli: 'flow_completed',
  commande_recue: 'order_created',
  paiement_confirme: 'payment_confirmed',
  paiement_echoue: 'payment_failed',
}

export const StepSchema = z.object({
  id: z.string().min(1).max(40).describe('Nom court unique de l’étape, ex. "accueil"'),
  action: z.enum([
    'message', 'choix', 'modele', 'formulaire', 'lien_paiement', 'catalogue', 'ajouter_etiquette', 'retirer_etiquette',
    'assistant_ia', 'assigner', 'requete_http', 'condition', 'delai', 'attendre_reponse',
  ]),
  texte: z.string().optional().describe('message, formulaire, lien_paiement, catalogue : texte envoyé. assistant_ia : consigne. Variables : {{ contact.first_name }}, {{ contact.name }}, {{ message.text }}, {{ order.total }}, {{ variables.NOM }}, {{ flow.response.CHAMP }}'),
  choix: z.array(z.object({ texte: z.string().trim().min(1).max(20), suite: z.string().optional().describe('id de l’étape de ce choix, ou "fin" (par défaut)') })).min(1).max(10).optional().describe('choix : question dans texte, puis 1 à 10 réponses à toucher (boutons jusqu’à 3, liste au-delà). suite de l’étape = chemin d’une autre réponse, sinon = aucune réponse à temps'),
  modele: z.string().optional().describe('modele : nom exact du modèle approuvé'),
  langue: z.string().optional().describe('modele : code langue, fr par défaut'),
  variables: z.array(z.string()).optional().describe('modele : valeurs de {{1}}, {{2}}… dans l’ordre'),
  formulaire_id: z.string().optional().describe('formulaire : id donné par lister_formulaires'),
  bouton: z.string().max(20).optional().describe('formulaire : texte du bouton'),
  montant: z.union([z.number(), z.string()]).optional().describe('lien_paiement : montant en FCFA ou variable'),
  etiquette: z.string().optional(),
  membre_id: z.string().optional().describe('assigner : "assistant" ou le membre_id d’une personne, donné par apercu'),
  url: z.string().optional().describe('requete_http'),
  methode: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
  corps: z.string().optional().describe('requete_http : corps JSON'),
  champ: z.string().optional().describe('condition : message.text, contact.name, order.total, variables.NOM, flow.response.CHAMP'),
  operateur: z.enum(['equals', 'not_equals', 'contains', 'not_contains', 'starts_with', 'ends_with', 'greater_than', 'less_than', 'empty', 'not_empty']).optional(),
  valeur: z.string().optional().describe('condition : valeur comparée'),
  minutes: z.number().min(1).max(43200).optional().describe('delai : durée. attendre_reponse et formulaire : attente maximale'),
  enregistrer_sous: z.string().optional().describe('attendre_reponse : nom de variable de la réponse'),
  suite: z.string().optional().describe('id de l’étape suivante, ou "fin". Par défaut : l’étape suivante de la liste'),
  sinon: z.string().optional().describe('condition fausse, ou aucune réponse à temps : id de l’étape, ou "fin" (par défaut)'),
})
export type Step = z.infer<typeof StepSchema>

const REQUIRED: Partial<Record<Step['action'], (keyof Step)[]>> = {
  message: ['texte'],
  choix: ['texte', 'choix'],
  modele: ['modele'],
  formulaire: ['formulaire_id'],
  lien_paiement: ['montant'],
  ajouter_etiquette: ['etiquette'],
  retirer_etiquette: ['etiquette'],
  assigner: ['membre_id'],
  requete_http: ['url'],
  condition: ['champ', 'operateur'],
  delai: ['minutes'],
}

function nodeOf(s: Step): Pick<BuilderNode, 'type' | 'data'> {
  const action = (actionType: string, actionPayload: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    type: 'actionNode' as const,
    data: { actionType, actionPayload, ...extra },
  })
  switch (s.action) {
    case 'message':
      return action('send_message', { text: s.texte })
    case 'choix':
      return action('send_choices', { text: s.texte, choices: (s.choix ?? []).map((c) => newChoice(c.texte)) }, { timeoutMinutes: s.minutes ?? 1440, saveAs: s.enregistrer_sous || 'choix' })
    case 'modele':
      return action(
        'send_template',
        { templateName: s.modele, languageCode: s.langue || 'fr', templateVariablesMapping: Object.fromEntries((s.variables ?? []).map((v, i) => [String(i + 1), v])) },
        { templateId: s.modele, templateName: s.modele, actionLanguage: s.langue || 'fr' }
      )
    case 'formulaire':
      return action('send_flow', { flowId: s.formulaire_id }, {
        flowId: s.formulaire_id,
        buttonText: s.bouton || 'Ouvrir',
        ctaMessage: s.texte || 'Veuillez remplir le formulaire :',
        waitForResponse: true,
        timeoutMinutes: s.minutes ?? 1440,
      })
    case 'lien_paiement':
      return action('create_saspay_payment', { paymentAmount: String(s.montant ?? ''), paymentMessage: s.texte || 'Réglez votre commande ici :' })
    case 'catalogue':
      return action('send_catalog', { message: s.texte || 'Voici notre catalogue' })
    case 'ajouter_etiquette':
      return action('add_tag', { tagName: s.etiquette })
    case 'retirer_etiquette':
      return action('remove_tag', { tagName: s.etiquette })
    case 'assistant_ia':
      return action('ai_agent', { prompt: s.texte ?? '' })
    case 'assigner':
      return action('assign_agent', { assignedUserId: s.membre_id }, s.membre_id === 'assistant' ? { assigneeName: 'l’assistant' } : {})
    case 'requete_http':
      return action('http_request', { method: s.methode || 'POST', url: s.url, authType: 'none', contentType: 'json', body: s.corps ?? '', queryParams: [], headersList: [] })
    case 'condition':
      return { type: 'conditionNode', data: { conditionField: s.champ, conditionType: s.operateur, conditionValue: s.valeur ?? '' } }
    case 'delai':
      return { type: 'delayNode', data: { delayMinutes: s.minutes } }
    case 'attendre_reponse':
      return { type: 'waitNode', data: { waitFor: 'reply', timeoutMinutes: s.minutes ?? 1440, saveAs: s.enregistrer_sous || 'reponse' } }
  }
}

export function buildGraph(trigger: { type: string; valeur?: string }, steps: Step[]) {
  const triggerType = TRIGGERS[trigger.type]
  if (!triggerType) throw new Error(`Déclencheur inconnu. Choix : ${Object.keys(TRIGGERS).join(', ')}`)
  if (!steps.length) throw new Error('Ajoutez au moins une étape.')

  const byId = new Map(steps.map((s, i) => [s.id, i]))
  if (byId.size !== steps.length) throw new Error('Deux étapes portent le même id.')
  for (const s of steps) {
    const missing = (REQUIRED[s.action] ?? []).filter((k) => s[k] === undefined || s[k] === '')
    if (missing.length) throw new Error(`Étape "${s.id}" (${s.action}) : il manque ${missing.join(', ')}.`)
    for (const target of [s.suite, s.sinon, ...(s.choix ?? []).map((c) => c.suite)]) {
      if (target && target !== 'fin' && !byId.has(target)) throw new Error(`Étape "${s.id}" : l’étape "${target}" n’existe pas.`)
    }
  }

  const ids = steps.map(() => randomUUID())
  const triggerId = randomUUID()
  const edges: BuilderEdge[] = [{ id: randomUUID(), source: triggerId, target: ids[0], type: 'flow' }]
  const nodes = steps.map((s, i) => ({ id: ids[i], position: { x: 0, y: 0 }, ...nodeOf(s) }) as BuilderNode)
  const placed = new Set<number>()

  const targetOf = (name: string | undefined, fallback: number | null) =>
    name === 'fin' ? null : name ? byId.get(name)! : fallback

  const connect = (index: number) => {
    if (placed.has(index)) return
    placed.add(index)
    const s = steps[index]
    const follow = targetOf(s.suite, s.action === 'choix' || index + 1 >= steps.length ? null : index + 1)
    const other = targetOf(s.sinon, null)
    const ways: [exit: string | null, target: number | null][] =
      s.action === 'condition'
        ? [['true', follow], ['false', other]]
        : s.action === 'choix'
          ? [...choicesOf(nodes[index].data).map((c, i): [string, number | null] => [c.id, targetOf(s.choix![i].suite, null)]), ['other', follow], ['timeout', other]]
          : s.action === 'attendre_reponse' || s.action === 'formulaire'
            ? [['next', follow], ['timeout', other]]
            : [[null, follow]]
    for (const [exit, target] of ways) {
      if (target === null) continue
      edges.push({ id: randomUUID(), source: ids[index], sourceHandle: exit, target: ids[target], type: 'flow' })
      connect(target)
    }
  }
  connect(0)

  const unreachable = steps.filter((_, i) => !placed.has(i)).map((s) => s.id)
  if (unreachable.length) throw new Error(`Étapes jamais atteintes : ${unreachable.join(', ')}. Reliez-les avec "suite" ou "sinon".`)

  const all: BuilderNode[] = [
    { id: triggerId, type: 'triggerNode', position: { x: 0, y: 0 }, data: { triggerType, triggerValue: trigger.valeur ?? '' } as any },
    ...nodes,
  ]
  return { nodes: arrange(all, edges), edges, triggerType, triggerValue: trigger.valeur ?? '' }
}
