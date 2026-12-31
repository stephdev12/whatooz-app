import type { IconName } from '@/components/icons/solar'
import type { Tone } from '@/components/ui/icon'
import type { Step } from './steps'

/** Ready to use: each one works once its texts are read over. */
export interface Recipe {
  id: string
  name: string
  hint: string
  icon: IconName
  tone: Tone
  trigger: { type: string; valeur?: string }
  steps: Step[]
}

export const RECIPES: Recipe[] = [
  {
    id: 'accueil', name: 'Accueillir un nouveau client', hint: 'Bonjour, puis une question', icon: 'hand', tone: 'amber',
    trigger: { type: 'premier_message' },
    steps: [
      { id: 'a', action: 'message', texte: 'Bonjour {{ contact.first_name }}, bienvenue ! Que cherchez-vous aujourd’hui ?' },
      { id: 'b', action: 'attendre_reponse', minutes: 180, enregistrer_sous: 'besoin', suite: 'c', sinon: 'd' },
      { id: 'c', action: 'message', texte: 'Merci, on vous répond dans un instant.', suite: 'fin' },
      { id: 'd', action: 'message', texte: 'On reste disponible si vous avez une question.' },
    ],
  },
  {
    id: 'menu', name: 'Proposer un menu', hint: 'Trois boutons, trois chemins', icon: 'list', tone: 'violet',
    trigger: { type: 'mot_cle', valeur: 'bonjour, bonsoir, salut, menu' },
    steps: [
      { id: 'a', action: 'choix', texte: 'Bonjour {{ contact.first_name }} ! Que souhaitez-vous faire ?', choix: [{ texte: 'Voir les articles', suite: 'b' }, { texte: 'Horaires', suite: 'c' }, { texte: 'Parler à quelqu’un', suite: 'd' }] },
      { id: 'b', action: 'catalogue', texte: 'Voici tous nos articles.', suite: 'fin' },
      { id: 'c', action: 'message', texte: 'Nous sommes ouverts du lundi au samedi, de 9 h à 19 h.', suite: 'fin' },
      { id: 'd', action: 'message', texte: 'D’accord, une personne de l’équipe vous répond très vite.', suite: 'fin' },
    ],
  },
  {
    id: 'prix', name: 'Répondre aux demandes de prix', hint: 'Mots « prix », « tarif », « combien »', icon: 'money', tone: 'green',
    trigger: { type: 'mot_cle', valeur: 'prix, tarif, combien' },
    steps: [
      { id: 'a', action: 'message', texte: 'Voici nos articles et leurs prix.' },
      { id: 'b', action: 'catalogue', texte: 'Touchez pour voir le catalogue.' },
      { id: 'c', action: 'ajouter_etiquette', etiquette: 'Intéressé' },
    ],
  },
  {
    id: 'commande', name: 'Encaisser une commande', hint: 'Lien de paiement automatique', icon: 'card', tone: 'teal',
    trigger: { type: 'commande_recue' },
    steps: [
      { id: 'a', action: 'message', texte: 'Merci {{ contact.first_name }} ! Votre commande de {{ order.total }} FCFA est bien notée.' },
      { id: 'b', action: 'lien_paiement', montant: '{{ order.total }}', texte: 'Réglez ici pour la confirmer :' },
    ],
  },
  {
    id: 'merci', name: 'Remercier après un paiement', hint: 'Confirmation et étiquette', icon: 'heart', tone: 'rose',
    trigger: { type: 'paiement_confirme' },
    steps: [
      { id: 'a', action: 'message', texte: 'Paiement reçu, merci {{ contact.first_name }} ! On prépare votre commande.' },
      { id: 'b', action: 'ajouter_etiquette', etiquette: 'Client' },
    ],
  },
  {
    id: 'relance', name: 'Relancer un paiement échoué', hint: 'Une heure après', icon: 'refresh', tone: 'orange',
    trigger: { type: 'paiement_echoue' },
    steps: [
      { id: 'a', action: 'delai', minutes: 60 },
      { id: 'b', action: 'message', texte: 'Bonjour {{ contact.first_name }}, votre paiement n’est pas passé. Voulez-vous un nouveau lien ?' },
    ],
  },
  {
    id: 'humain', name: 'Parler à quelqu’un', hint: 'Mots « conseiller », « humain »', icon: 'userCheck', tone: 'sky',
    trigger: { type: 'mot_cle', valeur: 'conseiller, humain, quelqu’un' },
    steps: [
      { id: 'a', action: 'message', texte: 'D’accord, une personne de l’équipe vous répond très vite.' },
      { id: 'b', action: 'ajouter_etiquette', etiquette: 'À rappeler' },
    ],
  },
]
