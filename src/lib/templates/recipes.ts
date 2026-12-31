import type { IconName } from '@/components/icons/solar'
import type { Tone } from '@/components/ui/icon'
import type { TemplateButton, TemplateCategory, TemplateDefinition, TemplateVariable } from './types'

/** Information the app fills in by itself, for each person. */
export const KNOWN_VARIABLES = [
  { source: 'contact_first_name', label: 'Prénom', example: 'Awa' },
  { source: 'contact_name', label: 'Nom complet', example: 'Awa Diallo' },
  { source: 'organization_name', label: 'Nom de l’entreprise', example: 'Ma boutique' },
]
const first: TemplateVariable = { id: 'contact_first_name', position: 1, label: 'Prénom', example: 'Awa', source: 'contact_first_name' }
const more = (...list: [string, string][]): TemplateVariable[] => list.map(([label, example], i) => ({ id: `info_${i + 2}`, position: i + 2, label, example }))
const reply = (text: string): TemplateButton => ({ type: 'QUICK_REPLY', text })

export interface TemplateRecipe {
  id: string
  title: string
  hint: string
  icon: IconName
  tone: Tone
  make: () => Omit<TemplateDefinition, 'name' | 'title' | 'language'>
}
const make = (category: TemplateCategory, text: string, variables: TemplateVariable[], rest: Partial<TemplateDefinition> = {}) => (): Omit<TemplateDefinition, 'name' | 'title' | 'language'> => ({
  type: 'STANDARD', category, header: { type: 'NONE' }, body: { text, parameterFormat: 'POSITIONAL', variables }, buttons: [], ...rest,
})
const STOP = { text: 'Répondez STOP pour ne plus recevoir nos offres.' }

export const TEMPLATE_RECIPES: TemplateRecipe[] = [
  {
    id: 'promotion', title: 'Promotion', hint: 'Une remise, une date de fin', icon: 'gift', tone: 'rose',
    make: make('MARKETING', 'Bonjour {{1}},\n\nprofitez de {{2}} sur toute la boutique jusqu’au {{3}} inclus.\n\nDites-nous ce qui vous plaît, on vous le met de côté.', [first, ...more(['Remise', '20 %'], ['Date de fin', '31 janvier'])], { footer: STOP, buttons: [reply('Voir les articles')] }),
  },
  {
    id: 'nouveautes', title: 'Nouveautés en images', hint: 'Des cartes à faire défiler', icon: 'image', tone: 'orange',
    make: make('MARKETING', 'Bonjour {{1}}, nos nouveautés viennent d’arriver. Laquelle vous plaît ?', [first], {
      type: 'MEDIA_CAROUSEL',
      carousel: { type: 'MEDIA', cards: [1, 2, 3].map(() => ({ media: { type: 'IMAGE' as const }, body: '', buttons: [reply('Je la veux')] })) },
    }),
  },
  {
    id: 'produits', title: 'Produits du catalogue', hint: 'À défiler, avec leur fiche', icon: 'product', tone: 'orange',
    make: make('MARKETING', 'Bonjour {{1}}, voici une sélection pour vous. Touchez un article pour le voir de près.', [first], {
      type: 'PRODUCT_CAROUSEL',
      carousel: { type: 'PRODUCT', cards: [], products: [] },
    }),
  },
  {
    id: 'relance_panier', title: 'Relance de panier', hint: 'Pour un achat resté en suspens', icon: 'cart', tone: 'amber',
    make: make('MARKETING', 'Bonjour {{1}}, votre panier vous attend encore. Il reste quelques pièces, voulez-vous le finaliser ?', [first], { footer: STOP, buttons: [reply('Finaliser'), reply('J’ai une question')] }),
  },
  {
    id: 'commande_en_route', title: 'Commande en route', hint: 'Numéro et jour de livraison', icon: 'delivery', tone: 'teal',
    make: make('UTILITY', 'Bonjour {{1}}, votre commande {{2}} est en route. Livraison prévue {{3}}.', [first, ...more(['Numéro de commande', 'A-1042'], ['Livraison', 'demain'])]),
  },
  {
    id: 'rappel_rendez_vous', title: 'Rappel de rendez-vous', hint: 'Avec confirmation en un geste', icon: 'calendar', tone: 'blue',
    make: make('UTILITY', 'Bonjour {{1}}, nous vous attendons {{2}} à {{3}}. Pouvez-vous confirmer votre venue ?', [first, ...more(['Jour', 'mardi 12 janvier'], ['Heure', '14 h'])], { buttons: [reply('Je confirme'), reply('Reporter')] }),
  },
  {
    id: 'des_nouvelles', title: 'Prendre des nouvelles', hint: 'Pour rouvrir la conversation', icon: 'hand', tone: 'green',
    make: make('MARKETING', 'Bonjour {{1}}, cela fait un moment ! Avez-vous besoin de quelque chose en ce moment ?', [first], { footer: STOP, buttons: [reply('Oui, dites-moi'), reply('Pas pour l’instant')] }),
  },
]
