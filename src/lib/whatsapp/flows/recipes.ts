import type { IconName } from '@/components/icons/solar'
import type { Tone } from '@/components/ui/icon'
import type { SimpleScreen } from './build'

export interface FormRecipe {
  id: string
  name: string
  hint: string
  icon: IconName
  tone: Tone
  category: string
  message: string
  button: string
  screens: SimpleScreen[]
}

/** Forms ready to publish once read over. */
export const FORM_RECIPES: FormRecipe[] = [
  {
    id: 'rendez-vous', name: 'Prise de rendez-vous', hint: 'Service, date et heure', icon: 'calendar', tone: 'blue', category: 'APPOINTMENT_BOOKING',
    message: 'Choisissez le moment qui vous arrange.', button: 'Réserver',
    screens: [
      { title: 'Votre rendez-vous', fields: [
        { type: 'choix_unique', label: 'Quel service vous intéresse ?', name: 'service', options: ['Consultation', 'Essayage', 'Autre'] },
        { type: 'date', label: 'Date', name: 'date' },
        { type: 'liste', label: 'Heure', name: 'heure', options: ['9 h', '11 h', '14 h', '16 h'] },
      ] },
      { title: 'Vos coordonnées', button: 'Réserver', fields: [
        { type: 'champ', label: 'Nom complet', name: 'nom' },
        { type: 'paragraphe', label: 'Une précision ?', name: 'precision', required: false },
      ] },
    ],
  },
  {
    id: 'commande', name: 'Commande', hint: 'Article, quantité, livraison', icon: 'cart', tone: 'orange', category: 'OTHER',
    message: 'Dites-nous ce que vous voulez, on prépare tout.', button: 'Commander',
    screens: [
      { title: 'Votre commande', fields: [
        { type: 'champ', label: 'Article', name: 'article' },
        { type: 'liste', label: 'Quantité', name: 'quantite', options: ['1', '2', '3', '4', '5'] },
      ] },
      { title: 'Livraison', button: 'Commander', fields: [
        { type: 'champ', label: 'Nom complet', name: 'nom' },
        { type: 'champ', label: 'Quartier', name: 'quartier' },
        { type: 'paragraphe', label: 'Repères pour trouver', name: 'adresse', required: false },
      ] },
    ],
  },
  {
    id: 'avis', name: 'Avis client', hint: 'Une note et un mot', icon: 'star', tone: 'amber', category: 'SURVEY',
    message: 'Votre avis nous aide à mieux faire. Une minute suffit.', button: 'Donner mon avis',
    screens: [
      { title: 'Votre avis', fields: [
        { type: 'choix_unique', label: 'Êtes-vous satisfait ?', name: 'note', options: ['Très satisfait', 'Satisfait', 'Peu satisfait', 'Pas du tout'] },
        { type: 'paragraphe', label: 'Que pouvons-nous améliorer ?', name: 'commentaire', required: false },
      ] },
    ],
  },
  {
    id: 'devis', name: 'Demande de devis', hint: 'Besoin, budget, délai', icon: 'receipt', tone: 'teal', category: 'LEAD_GENERATION',
    message: 'Quelques questions et nous vous envoyons un prix.', button: 'Demander un devis',
    screens: [
      { title: 'Votre projet', button: 'Envoyer', fields: [
        { type: 'paragraphe', label: 'De quoi avez-vous besoin ?', name: 'besoin' },
        { type: 'choix_unique', label: 'Budget', name: 'budget', options: ['Moins de 50 000 FCFA', '50 000 à 200 000 FCFA', 'Plus de 200 000 FCFA'] },
        { type: 'liste', label: 'Pour quand ?', name: 'delai', options: ['Cette semaine', 'Ce mois-ci', 'Plus tard'] },
      ] },
    ],
  },
  {
    id: 'inscription', name: 'Inscription', hint: 'Nom, e-mail et accord', icon: 'userPlus', tone: 'violet', category: 'SIGN_UP',
    message: 'Inscrivez-vous en quelques secondes.', button: 'S’inscrire',
    screens: [
      { title: 'Inscription', button: 'S’inscrire', fields: [
        { type: 'champ', label: 'Nom complet', name: 'nom' },
        { type: 'champ', label: 'E-mail', name: 'email', required: false },
        { type: 'accord', label: 'J’accepte de recevoir vos nouvelles', name: 'accord', required: false },
      ] },
    ],
  },
]
