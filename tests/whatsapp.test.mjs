import assert from 'node:assert/strict'
import test from 'node:test'
import { buildGraph } from '../src/lib/automations/steps.ts'
import { problemOf, replyPath } from '../src/lib/automations/blocks.ts'
import { compileTemplate, componentsOf } from '../src/lib/templates/compiler.ts'
import { buildTemplateComponents, templateFields } from '../src/lib/templates/fill.ts'
import { openingOf } from '../src/lib/whatsapp/flows/code.ts'

test('une question à choix : un chemin par réponse', () => {
  const { nodes, edges } = buildGraph({ type: 'mot_cle', valeur: 'menu' }, [
    { id: 'q', action: 'choix', texte: 'Que souhaitez-vous ?', choix: [{ texte: 'Prix', suite: 'p' }, { texte: 'Horaires d’été', suite: 'h' }], sinon: 'r' },
    { id: 'p', action: 'message', texte: 'Nos prix', suite: 'fin' },
    { id: 'h', action: 'message', texte: 'Nos horaires', suite: 'fin' },
    { id: 'r', action: 'message', texte: 'Toujours là ?' },
  ])
  assert.equal(problemOf(nodes, edges), null)
  const [, question, prices, hours] = nodes
  const to = (text) => replyPath(question, edges, text)
  assert.deepEqual(to('Prix'), { known: true, next: [prices.id] })
  assert.deepEqual(to('horaires d’ete !'), { known: true, next: [hours.id] }, 'écrit à la main, sans accent')
  assert.deepEqual(to('2'), { known: true, next: [hours.id] }, 'par son numéro')
  assert.deepEqual(to('Vous livrez ?'), { known: false, next: [] }, 'autre réponse, rien de prévu')
  assert.equal(edges.filter((e) => e.source === question.id && e.sourceHandle === 'timeout').length, 1)
})

test('deux choix identiques ou vides sont refusés', () => {
  const graph = (choix) => buildGraph({ type: 'mot_cle' }, [{ id: 'q', action: 'choix', texte: 'Oui ou non ?', choix }])
  const problem = (choix) => { const g = graph(choix); return problemOf(g.nodes, g.edges)?.text ?? null }
  assert.equal(problem([{ texte: 'Oui' }, { texte: 'Non' }]), null)
  assert.match(problem([{ texte: 'Oui' }, { texte: 'oui ' }]), /identiques/)
})

test('produits à défiler : deux cartes pour Meta, les produits choisis à l’envoi', () => {
  const definition = {
    name: 'selection', category: 'MARKETING', language: 'fr', type: 'PRODUCT_CAROUSEL', body: { text: 'Bonjour {{1}}', variables: [{ index: 1, example: 'Awa' }] }, buttons: [],
    carousel: { type: 'PRODUCT', cards: [], products: ['A', 'B', 'C'].map((retailerId) => ({ retailerId, catalogId: '1', name: retailerId })) },
  }
  const compiled = compileTemplate(definition)
  const sent = compiled.components.at(-1)
  assert.equal(sent.type, 'CAROUSEL')
  assert.deepEqual(sent.cards.map((c) => c.components[0]), [{ type: 'HEADER', format: 'PRODUCT' }, { type: 'HEADER', format: 'PRODUCT' }])
  const components = componentsOf({ definition_json: definition, compiled_payload: compiled })
  assert.ok(!templateFields(components).some((f) => f.kind === 'products'))
  const out = buildTemplateComponents(components, { body_1: { source: 'custom', customText: 'Awa' } }, { name: 'Awa', phone: '237' }, '')
  assert.deepEqual(out.at(-1).cards.map((c) => [c.card_index, c.components[0].parameters[0].product]), ['A', 'B', 'C'].map((id, i) => [i, { product_retailer_id: id, catalog_id: '1' }]))
})

test('formulaire : page de départ, ou données en direct', () => {
  assert.deepEqual(openingOf({ version: '7.2', screens: [{ id: 'DEBUT' }] }), { screen: 'DEBUT', exchange: false })
  assert.equal(openingOf({ version: '7.2', data_api_version: '3.0', screens: [{ id: 'DEBUT', data: { places: { type: 'array' } } }] }).exchange, true)
})
