'use client'

import React from 'react'
import {
  Zap, Layers, ShoppingCart, Tag, UserCheck, GitBranch, Timer, MessageCircleReply, ClipboardCheck,
  CreditCard, MessageSquareText, Hand,
} from 'lucide-react'
import {
  TelegramIcon, GoogleSheetsIcon, GoogleCalendarIcon, NotionIcon, WhatsAppIcon, PaymentCardIcon, WebhookIcon, AiAgentIcon,
} from './icons/app-icons'
import type { BuilderNodeType } from './types'

/**
 * Single source of truth for the builder blocks: palette, mobile picker,
 * node rendering (icon / subtitle) and default data of new nodes.
 */
export type BlockCategory = 'triggers' | 'whatsapp' | 'logic' | 'commerce' | 'crm' | 'integrations'

export interface BlockDef {
  key: string
  nodeType: BuilderNodeType
  subType?: string
  label: string
  description: string
  category: BlockCategory
  /** Short operation label shown under the node (n8n style "append: sheet") */
  subtitle: string
  icon: (size: number) => React.ReactNode
  /** Accent used for the icon tile glow */
  accent: string
  keywords?: string
}

const lucide = (Icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>, color: string) =>
  (size: number) => <Icon className="shrink-0" style={{ width: size, height: size, color }} />

export const CATEGORIES: { id: BlockCategory; label: string }[] = [
  { id: 'triggers', label: 'Déclencheurs' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'logic', label: 'Logique & attente' },
  { id: 'commerce', label: 'Commerce' },
  { id: 'crm', label: 'CRM' },
  { id: 'integrations', label: 'Intégrations' },
]

export const BLOCKS: BlockDef[] = [
  // Triggers
  { key: 'trigger:keyword', nodeType: 'triggerNode', subType: 'keyword', label: 'Mot-clé reçu', description: 'Un client envoie un mot-clé (ex : article, commande)', category: 'triggers', subtitle: 'mot-clé', icon: lucide(Zap, '#f59e0b'), accent: '#f59e0b', keywords: 'message texte keyword' },
  { key: 'trigger:first_message', nodeType: 'triggerNode', subType: 'first_message', label: 'Premier message', description: 'Un nouveau contact écrit pour la première fois', category: 'triggers', subtitle: 'nouveau contact', icon: lucide(Hand, '#f59e0b'), accent: '#f59e0b' },
  { key: 'trigger:flow_completed', nodeType: 'triggerNode', subType: 'flow_completed', label: 'Flow soumis', description: 'Un formulaire WhatsApp Flow est rempli', category: 'triggers', subtitle: 'flow soumis', icon: lucide(ClipboardCheck, '#06b6d4'), accent: '#06b6d4' },
  { key: 'trigger:order_created', nodeType: 'triggerNode', subType: 'order_created', label: 'Commande reçue', description: 'Panier validé depuis le catalogue WhatsApp', category: 'triggers', subtitle: 'commande', icon: lucide(ShoppingCart, '#10b981'), accent: '#10b981' },
  { key: 'trigger:payment_confirmed', nodeType: 'triggerNode', subType: 'payment_confirmed', label: 'Paiement confirmé', description: 'Un paiement SasPay est validé', category: 'triggers', subtitle: 'paiement', icon: lucide(CreditCard, '#10b981'), accent: '#10b981' },
  { key: 'trigger:api_request', nodeType: 'triggerNode', subType: 'api_request', label: 'Webhook entrant', description: 'Appel HTTP depuis un autre outil', category: 'triggers', subtitle: 'webhook', icon: (s) => <WebhookIcon size={s} />, accent: '#6366f1' },

  // WhatsApp
  { key: 'action:send_message', nodeType: 'actionNode', subType: 'send_message', label: 'Envoyer un message', description: 'Texte avec variables ({{ contact.name }}…)', category: 'whatsapp', subtitle: 'send: message', icon: (s) => <WhatsAppIcon size={s} />, accent: '#25d366', keywords: 'texte whatsapp' },
  { key: 'action:send_template', nodeType: 'actionNode', subType: 'send_template', label: 'Envoyer un modèle', description: 'Template Meta approuvé (hors fenêtre 24 h)', category: 'whatsapp', subtitle: 'send: template', icon: (s) => <WhatsAppIcon size={s} />, accent: '#25d366' },
  { key: 'action:send_flow', nodeType: 'actionNode', subType: 'send_flow', label: 'Envoyer un Flow', description: 'Formulaire natif WhatsApp, attend la réponse', category: 'whatsapp', subtitle: 'send: flow', icon: lucide(Layers, '#06b6d4'), accent: '#06b6d4', keywords: 'formulaire' },

  // Logic
  { key: 'logic:condition', nodeType: 'conditionNode', label: 'Si / Sinon', description: 'Deux chemins selon une condition', category: 'logic', subtitle: 'if', icon: lucide(GitBranch, '#22c55e'), accent: '#22c55e', keywords: 'condition if switch' },
  { key: 'logic:delay', nodeType: 'delayNode', label: 'Patienter', description: 'Attendre une durée (minutes, heures, jours)', category: 'logic', subtitle: 'délai', icon: lucide(Timer, '#ec4899'), accent: '#ec4899', keywords: 'wait delai pause' },
  { key: 'logic:wait_reply', nodeType: 'waitNode', subType: 'reply', label: 'Attendre la réponse', description: 'Pause jusqu’au prochain message du client', category: 'logic', subtitle: 'attente réponse', icon: lucide(MessageCircleReply, '#ec4899'), accent: '#ec4899', keywords: 'wait reply' },

  // Commerce
  { key: 'action:create_saspay_payment', nodeType: 'actionNode', subType: 'create_saspay_payment', label: 'Lien de paiement', description: 'Wave, Orange Money, MTN MoMo, carte', category: 'commerce', subtitle: 'saspay: lien', icon: (s) => <PaymentCardIcon size={s} />, accent: '#10b981', keywords: 'saspay payer' },
  { key: 'action:send_catalog', nodeType: 'actionNode', subType: 'send_catalog', label: 'Envoyer le catalogue', description: 'Bouton vers le catalogue WhatsApp', category: 'commerce', subtitle: 'send: catalog', icon: lucide(ShoppingCart, '#10b981'), accent: '#10b981' },
  { key: 'action:send_product', nodeType: 'actionNode', subType: 'send_product', label: 'Envoyer un produit', description: 'Fiche produit interactive', category: 'commerce', subtitle: 'send: product', icon: lucide(ShoppingCart, '#f97316'), accent: '#f97316' },
  { key: 'action:send_product_list', nodeType: 'actionNode', subType: 'send_product_list', label: 'Liste de produits', description: 'Menu de sélection de produits', category: 'commerce', subtitle: 'send: products', icon: lucide(ShoppingCart, '#f97316'), accent: '#f97316' },
  { key: 'action:send_product_carousel', nodeType: 'actionNode', subType: 'send_product_carousel', label: 'Carousel de produits', description: '2 à 10 cartes défilables', category: 'commerce', subtitle: 'send: carousel', icon: lucide(ShoppingCart, '#f97316'), accent: '#f97316' },

  // CRM
  { key: 'action:add_tag', nodeType: 'actionNode', subType: 'add_tag', label: 'Ajouter un tag', description: 'Étiqueter le contact', category: 'crm', subtitle: 'tag: add', icon: lucide(Tag, '#8b5cf6'), accent: '#8b5cf6' },
  { key: 'action:remove_tag', nodeType: 'actionNode', subType: 'remove_tag', label: 'Retirer un tag', description: 'Supprimer une étiquette', category: 'crm', subtitle: 'tag: remove', icon: lucide(Tag, '#f43f5e'), accent: '#f43f5e' },
  { key: 'action:assign_agent', nodeType: 'actionNode', subType: 'assign_agent', label: 'Assigner un conseiller', description: 'Transférer à un humain de l’équipe', category: 'crm', subtitle: 'assign', icon: lucide(UserCheck, '#0ea5e9'), accent: '#0ea5e9' },

  // Integrations
  { key: 'action:google_sheets', nodeType: 'actionNode', subType: 'google_sheets', label: 'Google Sheets', description: 'Ajouter, lire ou mettre à jour une ligne', category: 'integrations', subtitle: 'append: sheet', icon: (s) => <GoogleSheetsIcon size={s} />, accent: '#0f9d58', keywords: 'tableur excel' },
  { key: 'action:ai_agent', nodeType: 'actionNode', subType: 'ai_agent', label: 'Agent IA', description: 'Réponse générée selon vos consignes', category: 'integrations', subtitle: 'ai: reply', icon: (s) => <AiAgentIcon size={s} />, accent: '#f59e0b', keywords: 'gpt claude gemini' },
  { key: 'action:http_request', nodeType: 'actionNode', subType: 'http_request', label: 'Requête HTTP', description: 'Appeler n’importe quelle API', category: 'integrations', subtitle: 'http', icon: (s) => <WebhookIcon size={s} />, accent: '#6366f1', keywords: 'api webhook' },
  { key: 'action:telegram_message', nodeType: 'actionNode', subType: 'telegram_message', label: 'Telegram', description: 'Alerte dans un canal Telegram', category: 'integrations', subtitle: 'send: telegram', icon: (s) => <TelegramIcon size={s} />, accent: '#0ea5e9' },
  { key: 'action:google_calendar', nodeType: 'actionNode', subType: 'google_calendar', label: 'Google Calendar', description: 'Créer un rendez-vous', category: 'integrations', subtitle: 'create: event', icon: (s) => <GoogleCalendarIcon size={s} />, accent: '#4285f4' },
  { key: 'action:notion', nodeType: 'actionNode', subType: 'notion', label: 'Notion', description: 'Créer une page ou un lead', category: 'integrations', subtitle: 'create: page', icon: (s) => <NotionIcon size={s} />, accent: '#a1a1aa' },
]

/** Finds the block definition matching a node (for icon / subtitle rendering). */
export function blockForNode(type: string | undefined, data: any): BlockDef | undefined {
  if (type === 'triggerNode') return BLOCKS.find((b) => b.nodeType === 'triggerNode' && b.subType === (data?.triggerType || 'keyword'))
  if (type === 'actionNode') return BLOCKS.find((b) => b.nodeType === 'actionNode' && b.subType === (data?.actionType || 'send_message'))
  if (type === 'waitNode') return BLOCKS.find((b) => b.key === 'logic:wait_reply')
  if (type === 'delayNode') return BLOCKS.find((b) => b.key === 'logic:delay')
  if (type === 'conditionNode') return BLOCKS.find((b) => b.key === 'logic:condition')
  return undefined
}

/** Operation subtitle, refined by node settings (e.g. Google Sheets operation). */
export function nodeSubtitle(type: string | undefined, data: any): string {
  if (type === 'actionNode' && data?.actionType === 'google_sheets') {
    const op = data?.actionPayload?.sheetsOperation || 'append_row'
    return op === 'read_rows' ? 'read: sheet' : op === 'update_row' ? 'update: sheet' : 'append: sheet'
  }
  if (type === 'delayNode') {
    const m = Number(data?.delayMinutes || 0)
    if (m >= 1440 && m % 1440 === 0) return `${m / 1440} jour${m >= 2880 ? 's' : ''}`
    if (m >= 60 && m % 60 === 0) return `${m / 60} h`
    return `${m} min`
  }
  if (type === 'triggerNode' && data?.triggerType === 'keyword' && data?.triggerValue) {
    return `« ${String(data.triggerValue).slice(0, 18)} »`
  }
  return blockForNode(type, data)?.subtitle ?? ''
}

/** Default data for a new node of a given block. */
export function createNodeData(block: BlockDef): Record<string, unknown> {
  const base = { label: block.label }
  if (block.nodeType === 'triggerNode') return { ...base, triggerType: block.subType || 'keyword', triggerValue: '' }
  if (block.nodeType === 'conditionNode') return { ...base, conditionField: 'message.text', conditionType: 'equals', conditionValue: '' }
  if (block.nodeType === 'delayNode') return { ...base, delayMinutes: 60 }
  if (block.nodeType === 'waitNode') return { ...base, waitFor: block.subType || 'reply', timeoutMinutes: 1440, saveAs: 'reponse' }

  const t = block.subType || 'send_message'
  const action = (payload: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ ...base, actionType: t, actionPayload: payload, ...extra })
  switch (t) {
    case 'send_template':
      return action({ templateVariablesMapping: {} }, { templateId: '', actionLanguage: 'fr' })
    case 'send_flow':
      return action({}, { flowId: '', buttonText: 'Ouvrir', ctaMessage: 'Veuillez remplir le formulaire :', waitForResponse: true, timeoutMinutes: 1440 })
    case 'create_saspay_payment':
      return action({ paymentMessage: 'Réglez votre commande via ce lien sécurisé :', paymentAmount: '' })
    case 'add_tag':
    case 'remove_tag':
      return action({ tagName: '' })
    case 'assign_agent':
      return action({ agentId: '' })
    case 'ai_agent':
      return action({ prompt: 'Réponds au client de façon professionnelle et concise.' })
    case 'http_request':
      return action({ method: 'POST', url: '', authType: 'none', contentType: 'json', body: '', queryParams: [], headersList: [] })
    case 'telegram_message':
      return action({ telegramOperation: 'send_message', telegramBotToken: '', telegramChatId: '', telegramText: 'Nouveau prospect {{ contact.name }} ({{ contact.phone }})', telegramParseMode: 'HTML' })
    case 'google_sheets':
      return action({ sheetsOperation: 'append_row', sheetsConnectionId: '', sheetsSpreadsheetId: '', sheetsSheetName: '', sheetsColumns: [], sheetsAutoMapFlow: true })
    case 'google_calendar':
      return action({ calendarOperation: 'create_event', calendarId: 'primary', calendarSummary: 'Rendez-vous : {{ contact.name }}', calendarDescription: 'Planifié via WhatsApp pour {{ contact.phone }}', calendarStartTime: '', calendarEndTime: '', calendarAttendeeEmail: '' })
    case 'notion':
      return action({ notionOperation: 'create_page', notionApiKey: '', notionDatabaseId: '', notionPageTitle: 'Lead : {{ contact.name }}', notionPropertiesJson: '{\n  "Téléphone": "{{ contact.phone }}"\n}' })
    default:
      return action({ text: '' })
  }
}

export const MessageIcon = MessageSquareText
