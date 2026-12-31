import assert from 'node:assert/strict'
import test from 'node:test'
import { buildGraph } from '../src/lib/automations/steps.ts'
import { problemOf, replyPath } from '../src/lib/automations/blocks.ts'
import { compileTemplate, componentsOf } from '../src/lib/templates/compiler.ts'
import { buildTemplateComponents, hasExpiredMedia, hasLentMedia, missingFields, templateFields } from '../src/lib/templates/fill.ts'
import { categoryOf } from '../src/lib/templates/types.ts'
import { validateTemplate } from '../src/lib/templates/validator.ts'
import { openingOf } from '../src/lib/whatsapp/flows/code.ts'
import { parseInboundMessage } from '../src/lib/whatsapp/inbound/parse.ts'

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

test('un bouton touché est reconnu par son identifiant, même renommé depuis', () => {
  const { nodes, edges } = buildGraph({ type: 'mot_cle', valeur: 'menu' }, [
    { id: 'q', action: 'choix', texte: 'Que souhaitez-vous ?', choix: [{ texte: 'Prix', suite: 'p' }, { texte: 'Horaires', suite: 'h' }] },
    { id: 'p', action: 'message', texte: 'Nos prix', suite: 'fin' },
    { id: 'h', action: 'message', texte: 'Nos horaires', suite: 'fin' },
  ])
  const [, question, , hours] = nodes
  const id = question.data.actionPayload.choices[1].id
  assert.deepEqual(replyPath(question, edges, 'Ancien nom', id), { known: true, next: [hours.id] })

  const tap = (interactive) => parseInboundMessage({ id: 'w', from: '237600000000', type: 'interactive', context: { id: 'question' }, interactive }, {}, 'messages')
  const button = tap({ type: 'button_reply', button_reply: { id, title: 'Horaires' } })
  assert.deepEqual([button.choiceId, button.contextWamid, button.text], [id, 'question', 'Horaires'])
  assert.equal(tap({ type: 'list_reply', list_reply: { id, title: 'Horaires' } }).choiceId, id)
  assert.equal(parseInboundMessage({ id: 'w', from: '237600000000', type: 'text', text: { body: 'Horaires' } }, {}, 'messages').choiceId, null)
})

test('image d’exemple : le lien prêté par Meta n’est jamais envoyé, notre copie oui', () => {
  const link = (seconds) => `https://scontent.whatsapp.net/v/x.jpg?ccb=1&oe=${Math.floor(Date.now() / 1000 + seconds).toString(16).toUpperCase()}`
  const header = (url) => ({ type: 'HEADER', format: 'IMAGE', example: { header_handle: [url] } })
  const body = { type: 'BODY', text: 'Bonjour' }
  const sent = (components, filling = {}) => buildTemplateComponents(components, filling, {}, '')[0].parameters[0].image.link
  const [fresh, old] = [link(86400), link(-86400)]

  assert.equal(hasExpiredMedia([header(fresh), body]), false)
  assert.equal(hasLentMedia([header(fresh), body]), true)
  assert.throws(() => sent([header(fresh), body]), /Il manque l’image/)
  assert.throws(() => sent([header(fresh), body], { header_media_url: { customText: fresh } }), /Il manque l’image/, 'même recopié à la main')
  assert.deepEqual(missingFields([header(fresh), body], {}), [], 'rien à demander : elle est copiée à l’envoi')

  assert.equal(hasExpiredMedia([header(old), body]), true)
  assert.throws(() => sent([header(old), body]), /Il manque l’image/)
  assert.deepEqual(missingFields([header(old), body], {}).map((f) => f.kind), ['image'])
  assert.equal(sent([header(old), body], { header_media_url: { customText: 'https://a.test/b.jpg' } }), 'https://a.test/b.jpg')
  assert.equal(hasExpiredMedia([{ type: 'CAROUSEL', cards: [{ components: [header(old)] }] }]), true)
  const ours = { type: 'HEADER', format: 'IMAGE', example: { header_url: ['https://a.test/ours.jpg'], header_handle: [old] } }
  assert.deepEqual([hasExpiredMedia([ours]), hasLentMedia([ours])], [false, false], 'notre copie suffit')
  assert.equal(sent([ours, body]), 'https://a.test/ours.jpg')
  assert.equal(hasLentMedia([{ type: 'CAROUSEL', cards: [{ components: [header(fresh)] }] }]), true)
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

test('cartes à défiler : toujours une promotion, boutons de 25 lettres au plus', () => {
  const card = (text) => ({ media: { type: 'IMAGE', mediaUrl: 'https://a.test/1.jpg' }, body: 'Sac', buttons: [{ type: 'QUICK_REPLY', text }] })
  const make = (text) => ({ name: 'n', category: 'UTILITY', language: 'fr', type: 'MEDIA_CAROUSEL', body: { text: 'Nos nouveautés' }, carousel: { type: 'MEDIA', cards: [card(text), card(text)] } })
  assert.equal(categoryOf(make('Je la veux')), 'MARKETING')
  assert.equal(categoryOf({ category: 'MARKETING', carousel: { type: 'PRODUCT', cards: [], products: [] } }), 'MARKETING')
  assert.equal(categoryOf({ category: 'UTILITY', carousel: undefined }), 'UTILITY')
  assert.equal(validateTemplate(make('Je la veux')).valid, true)
  assert.match(validateTemplate(make('a'.repeat(26))).errors[0].message, /25 caractères/)
})

test('formulaire : page de départ, ou données en direct', () => {
  assert.deepEqual(openingOf({ version: '7.2', screens: [{ id: 'DEBUT' }] }), { screen: 'DEBUT', exchange: false })
  assert.equal(openingOf({ version: '7.2', data_api_version: '3.0', screens: [{ id: 'DEBUT', data: { places: { type: 'array' } } }] }).exchange, true)
})
