import { randomUUID } from 'crypto'
import { z } from 'zod'
import type { BuilderEdge, BuilderNode, TriggerType } from '@/components/automations/builder/types'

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
    'message', 'modele', 'formulaire', 'lien_paiement', 'catalogue', 'ajouter_etiquette', 'retirer_etiquette',
    'assistant_ia', 'assigner', 'requete_http', 'condition', 'delai', 'attendre_reponse',
  ]),
  texte: z.string().optional().describe('message, formulaire, lien_paiement, catalogue : texte envoyé. assistant_ia : consigne. Variables : {{ contact.name }}, {{ message.text }}, {{ order.total }}, {{ variables.NOM }}, {{ flow.response.CHAMP }}'),
  modele: z.string().optional().describe('modele : nom exact du modèle approuvé'),
  langue: z.string().optional().describe('modele : code langue, fr par défaut'),
  variables: z.array(z.string()).optional().describe('modele : valeurs de {{1}}, {{2}}… dans l’ordre'),
  formulaire_id: z.string().optional().describe('formulaire : id donné par lister_formulaires'),
  bouton: z.string().max(20).optional().describe('formulaire : texte du bouton'),
  montant: z.union([z.number(), z.string()]).optional().describe('lien_paiement : montant en FCFA ou variable'),
  etiquette: z.string().optional(),
  membre_id: z.string().optional().describe('assigner : user_id d’un membre de l’équipe'),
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

const LABELS: Record<Step['action'], string> = {
  message: 'Envoyer un message',
  modele: 'Envoyer un modèle',
  formulaire: 'Envoyer un formulaire',
  lien_paiement: 'Lien de paiement',
  catalogue: 'Envoyer le catalogue',
  ajouter_etiquette: 'Ajouter une étiquette',
  retirer_etiquette: 'Retirer une étiquette',
  assistant_ia: 'Réponse de l’assistant',
  assigner: 'Confier à un membre',
  requete_http: 'Requête HTTP',
  condition: 'Si / Sinon',
  delai: 'Patienter',
  attendre_reponse: 'Attendre la réponse',
}

const REQUIRED: Partial<Record<Step['action'], (keyof Step)[]>> = {
  message: ['texte'],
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
  const label = LABELS[s.action]
  const action = (actionType: string, actionPayload: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    type: 'actionNode' as const,
    data: { label, actionType, actionPayload, ...extra },
  })
  switch (s.action) {
    case 'message':
      return action('send_message', { text: s.texte })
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
      return action('assign_agent', { assignedUserId: s.membre_id })
    case 'requete_http':
      return action('http_request', { method: s.methode || 'POST', url: s.url, authType: 'none', contentType: 'json', body: s.corps ?? '', queryParams: [], headersList: [] })
    case 'condition':
      return { type: 'conditionNode', data: { label, conditionField: s.champ, conditionType: s.operateur, conditionValue: s.valeur ?? '' } }
    case 'delai':
      return { type: 'delayNode', data: { label, delayMinutes: s.minutes } }
    case 'attendre_reponse':
      return { type: 'waitNode', data: { label, waitFor: 'reply', timeoutMinutes: s.minutes ?? 1440, saveAs: s.enregistrer_sous || 'reponse' } }
  }
}

const GAP_X = 220
const GAP_Y = 170

export function buildGraph(trigger: { type: string; valeur?: string }, steps: Step[]) {
  const triggerType = TRIGGERS[trigger.type]
  if (!triggerType) throw new Error(`Déclencheur inconnu. Choix : ${Object.keys(TRIGGERS).join(', ')}`)
  if (!steps.length) throw new Error('Ajoutez au moins une étape.')

  const byId = new Map(steps.map((s, i) => [s.id, i]))
  if (byId.size !== steps.length) throw new Error('Deux étapes portent le même id.')
  for (const s of steps) {
    const missing = (REQUIRED[s.action] ?? []).filter((k) => s[k] === undefined || s[k] === '')
    if (missing.length) throw new Error(`Étape "${s.id}" (${s.action}) : il manque ${missing.join(', ')}.`)
    for (const target of [s.suite, s.sinon]) {
      if (target && target !== 'fin' && !byId.has(target)) throw new Error(`Étape "${s.id}" : l’étape "${target}" n’existe pas.`)
    }
  }

  const ids = steps.map(() => randomUUID())
  const triggerId = randomUUID()
  const edges: BuilderEdge[] = [{ id: randomUUID(), source: triggerId, target: ids[0], type: 'flow' }]
  const place = new Map<number, { x: number; y: number }>()

  const targetOf = (name: string | undefined, fallback: number | null) =>
    name === 'fin' ? null : name ? byId.get(name)! : fallback

  const lay = (index: number, x: number, y: number) => {
    if (place.has(index)) return
    place.set(index, { x, y })
    const s = steps[index]
    const branches = s.action === 'condition' || s.action === 'attendre_reponse' || s.action === 'formulaire'
    const main = targetOf(s.suite, index + 1 < steps.length ? index + 1 : null)
    const other = branches ? targetOf(s.sinon, null) : null
    const handle = s.action === 'condition' ? ['true', 'false'] : branches ? ['next', 'timeout'] : [null, null]
    if (main !== null) {
      edges.push({ id: randomUUID(), source: ids[index], sourceHandle: handle[0], target: ids[main], type: 'flow' })
      lay(main, x + GAP_X, y)
    }
    if (other !== null) {
      edges.push({ id: randomUUID(), source: ids[index], sourceHandle: handle[1], target: ids[other], type: 'flow' })
      lay(other, x + GAP_X, y + GAP_Y)
    }
  }
  lay(0, GAP_X, 0)

  const unreachable = steps.filter((_, i) => !place.has(i)).map((s) => s.id)
  if (unreachable.length) throw new Error(`Étapes jamais atteintes : ${unreachable.join(', ')}. Reliez-les avec "suite" ou "sinon".`)

  const nodes: BuilderNode[] = [
    { id: triggerId, type: 'triggerNode', position: { x: 0, y: 0 }, data: { label: 'Déclencheur', triggerType, triggerValue: trigger.valeur ?? '' } as any },
    ...steps.map((s, i) => ({ id: ids[i], position: place.get(i)!, ...nodeOf(s) }) as BuilderNode),
  ]
  return { nodes, edges, triggerType, triggerValue: trigger.valeur ?? '' }
}
