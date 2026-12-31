/** What a form's code says, without changing it. Safe in the browser. */

const KNOWN = [
  'Form', 'Footer', 'TextHeading', 'TextSubheading', 'TextBody', 'TextCaption', 'TextInput', 'TextArea', 'Dropdown',
  'RadioButtons', 'RadioButtonsGroup', 'CheckboxGroup', 'DatePicker', 'OptIn', 'PhotoPicker', 'DocumentPicker',
]

/** Asks a server for its data while the customer fills it in */
export const isLive = (flowJson: any) => Boolean(flowJson?.data_api_version)

/** Conditions, live data, images…: the page editor would lose them, so the code stays the reference. */
export function needsCode(flowJson: any): boolean {
  if (!flowJson || flowJson._whatooz_visual_state || !Array.isArray(flowJson.screens)) return false
  if (isLive(flowJson)) return true
  const rich = (node: any): boolean =>
    !node ||
    typeof node !== 'object' ||
    !KNOWN.includes(node.type) ||
    ['visible', 'enabled', 'on-select-action', 'init-values', 'error-message'].some((k) => node[k] !== undefined) ||
    [node.label, node.text, node.description, node['helper-text'], node['data-source']].some((v) => typeof v === 'string' && v.includes('${')) ||
    Array.isArray(node.text) ||
    (node.children ?? []).some(rich)
  return flowJson.screens.some((s: any) => s.sensitive || (s.layout?.children ?? []).some(rich)) || Object.values(flowJson.routing_model ?? {}).some((next) => Array.isArray(next) && next.length > 1)
}

/** How the form opens: on its first page, or by asking the server when that page waits for data. */
export function openingOf(flowJson: any): { screen: string; exchange: boolean } {
  const first = flowJson?.screens?.[0]
  return { screen: first?.id || 'SCREEN_A', exchange: isLive(flowJson) && Object.keys(first?.data ?? {}).length > 0 }
}

/** Reads code typed or pasted. Throws in plain words. */
export function readCode(text: string): any {
  let json: any
  try {
    json = JSON.parse(text)
  } catch (e: any) {
    const at = Number(String(e?.message).match(/position (\d+)/)?.[1])
    throw new Error(Number.isFinite(at) ? `Une virgule ou un guillemet manque vers la ligne ${text.slice(0, at).split('\n').length}.` : 'Ce code n’est pas complet.')
  }
  if (typeof json?.version !== 'string') throw new Error('Il manque « version » en haut du code.')
  if (!Array.isArray(json.screens) || !json.screens.length) throw new Error('Il manque « screens » : la liste des pages.')
  const ids = json.screens.map((s: any) => s?.id)
  const wrong = ids.find((id: any) => typeof id !== 'string' || !/^[A-Za-z_]+$/.test(id))
  if (wrong !== undefined) throw new Error(`Le nom de page « ${wrong ?? ''} » doit contenir seulement des lettres et des tirets bas.`)
  if (ids.includes('SUCCESS')) throw new Error('« SUCCESS » est réservé par WhatsApp : renommez cette page.')
  if (new Set(ids).size !== ids.length) throw new Error('Deux pages portent le même nom.')
  if (json.screens.some((s: any) => !s.layout)) throw new Error('Chaque page doit avoir un « layout ».')
  return Object.fromEntries(Object.entries(json).filter(([k]) => !k.startsWith('_')))
}

/** The code as WhatsApp gets it */
export const writeCode = (flowJson: any) => JSON.stringify(Object.fromEntries(Object.entries(flowJson ?? {}).filter(([k]) => !k.startsWith('_'))), null, 2)
