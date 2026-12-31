/** What Meta answers, in words that say what to do. Codes: Meta's own list of WhatsApp errors. */
const WORDS: Record<number, string> = {
  4: 'Trop de demandes d’un coup. Réessayez dans quelques minutes.',
  190: 'La liaison avec Meta a expiré. Reliez de nouveau votre numéro.',
  368: 'Meta a suspendu ce compte WhatsApp. Consultez votre compte Meta Business.',
  80007: 'Trop de demandes d’un coup. Réessayez dans quelques minutes.',
  130403: 'Vous avez bloqué cette personne sur WhatsApp.',
  130429: 'Trop de messages d’un coup. Réessayez dans un instant.',
  130472: 'WhatsApp n’a pas remis ce message : cette personne fait partie d’un test de Meta sur les messages publicitaires.',
  130497: 'WhatsApp n’autorise pas votre activité à écrire dans ce pays.',
  131016: 'WhatsApp est momentanément indisponible. Réessayez dans un instant.',
  131021: 'Ce numéro est celui de votre boutique : écrivez à un autre.',
  131026: 'Cette personne n’est pas joignable sur WhatsApp, ou son application est trop ancienne.',
  131030: 'Ce numéro de test ne peut écrire qu’aux personnes autorisées dans Meta.',
  131031: 'Meta a bloqué ce compte WhatsApp. Consultez votre compte Meta Business.',
  131037: 'Meta doit d’abord approuver le nom affiché de ce numéro.',
  131042: 'Ajoutez ou vérifiez le moyen de paiement de votre compte WhatsApp dans Meta.',
  131045: 'Ce numéro n’est pas activé. Vérifiez-le dans Réglages, Numéros WhatsApp.',
  131047: 'Cette personne n’a pas écrit depuis 24 h : envoyez-lui un modèle.',
  131048: 'WhatsApp limite vos envois, car des messages ont été signalés. Attendez avant de recommencer.',
  131049: 'WhatsApp n’a pas remis ce message : cette personne en reçoit déjà beaucoup. Réessayez après 24 h.',
  131050: 'Cette personne ne veut plus recevoir vos messages publicitaires.',
  131051: 'WhatsApp n’accepte pas ce type de message.',
  131052: 'Le fichier envoyé par le client est introuvable. Demandez-lui de le renvoyer.',
  131053: 'WhatsApp n’accepte pas ce fichier.',
  131056: 'Trop de messages à la même personne. Patientez un peu.',
  131057: 'Votre compte WhatsApp est en maintenance. Réessayez dans quelques minutes.',
  131064: 'WhatsApp limite vos envois, car des modèles sont mal classés.',
  132000: 'Il manque une information dans ce modèle.',
  132001: 'Ce modèle n’est pas approuvé dans cette langue.',
  132005: 'Le texte du modèle est trop long une fois rempli.',
  132007: 'Ce modèle ne respecte pas les règles de WhatsApp.',
  132012: 'Une information du modèle n’a pas le bon format.',
  132015: 'WhatsApp a mis ce modèle en pause, car il plaît peu. Modifiez-le.',
  132016: 'WhatsApp a désactivé ce modèle. Créez-en un autre.',
  132068: 'WhatsApp a bloqué ce formulaire. Corrigez-le puis publiez-le de nouveau.',
  132069: 'WhatsApp limite ce formulaire à 10 envois par heure. Corrigez-le.',
  133005: 'Le code à 6 chiffres n’est pas le bon.',
  133006: 'Vérifiez d’abord ce numéro dans Meta, avec le code reçu par SMS.',
  133008: 'Trop d’essais avec un mauvais code. Réessayez plus tard.',
  133009: 'Code saisi trop vite. Réessayez dans un instant.',
  133010: 'Ce numéro n’est pas activé. Vérifiez-le dans Réglages, Numéros WhatsApp.',
  133015: 'Ce numéro vient d’être supprimé chez Meta. Réessayez dans 5 minutes.',
  133016: 'Trop d’essais sur ce numéro. Réessayez dans 72 h.',
  2388269: 'Meta accepte les cartes à défiler seulement dans une promotion.',
  2388039: 'Ce modèle est en cours d’examen : attendez la réponse de WhatsApp.',
  2388019: 'Votre compte a atteint le nombre maximal de modèles.',
  2388293: 'Trop d’informations à remplir pour un texte si court. Allongez-le.',
  2388299: 'Le texte ne peut pas commencer ni finir par une information à remplir.',
}

export const explain = (code?: number | string | null, otherwise?: string | null) => WORDS[Number(code)] ?? otherwise ?? null

export class MetaError extends Error {
  constructor(
    message: string,
    readonly code?: number
  ) {
    super(message)
  }
}
