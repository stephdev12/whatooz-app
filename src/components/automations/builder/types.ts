import { Node, Edge } from '@xyflow/react'

export type BuilderNodeType = 'triggerNode' | 'actionNode' | 'conditionNode' | 'delayNode' | 'waitNode'

export type TriggerType =
  | 'keyword'
  | 'first_message'
  | 'new_contact'
  | 'menu_click'
  | 'flow_completed'
  | 'order_created'
  | 'payment_confirmed'
  | 'payment_failed'
  | 'api_request'

export type ActionType =
  | 'send_message'
  | 'send_template'
  | 'send_flow'
  | 'send_product'
  | 'send_product_list'
  | 'send_product_carousel'
  | 'send_catalog'
  | 'create_saspay_payment'
  | 'add_tag'
  | 'remove_tag'
  | 'assign_agent'
  | 'ai_agent'
  | 'http_request'
  | 'telegram_message'
  | 'google_sheets'
  | 'google_calendar'
  | 'notion'

export type ConditionOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'ends_with'
  | 'greater_than'
  | 'less_than'
  | 'exists'
  | 'empty'
  | 'not_empty'

export interface BaseNodeData extends Record<string, unknown> {
  label: string
  executionStatus?: 'idle' | 'running' | 'success' | 'error'
  executionError?: string
}

export interface TriggerNodeData extends BaseNodeData {
  triggerType: TriggerType
  triggerValue?: string
  webhookConfig?: {
    expectedFields?: string[] // e.g. ['phone', 'name', 'amount']
  }
}

export interface ActionNodeData extends BaseNodeData {
  actionType: ActionType
  templateId?: string
  templateName?: string
  actionLanguage?: string
  flowId?: string
  buttonText?: string
  ctaMessage?: string
  catalogMessage?: string
  paymentMessage?: string
  paymentAmount?: number | string
  tagName?: string
  assignedUserId?: string
  agentPrompt?: string
  actionPayload?: {
    text?: string
    templateName?: string
    templateId?: string
    languageCode?: string
    headerImageUrl?: string
    flowId?: string
    flowCta?: string
    bodyText?: string
    catalogId?: string
    productRetailerId?: string
    productRetailerIds?: string[] | string
    sections?: any[]
    thumbnailProductRetailerId?: string
    templateVariablesMapping?: Record<string, string> // e.g. { '1': 'contact.name' }
    amount?: number | string
    tagName?: string
    assignedUserId?: string
    agentPrompt?: string
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    url?: string
    headers?: Record<string, string>
    body?: string
    // Advanced HTTP Request Options (Workflow Engine)
    authType?: 'none' | 'bearer' | 'basic' | 'header' | 'query'
    authToken?: string
    authUsername?: string
    authPassword?: string
    authHeaderName?: string
    authHeaderValue?: string
    authQueryName?: string
    authQueryValue?: string
    queryParams?: Array<{ key: string; value: string }>
    headersList?: Array<{ key: string; value: string }>
    contentType?: 'json' | 'form' | 'raw'
    timeoutMs?: number

    // Telegram Node Options
    telegramOperation?: 'send_message' | 'send_photo' | 'send_document'
    telegramBotToken?: string
    telegramChatId?: string
    telegramText?: string
    telegramMediaUrl?: string
    telegramCaption?: string
    telegramParseMode?: 'HTML' | 'Markdown' | 'None'

    // Google Sheets Node Options
    sheetsOperation?: 'append_row' | 'read_rows' | 'update_row' | 'clear'
    sheetsAuthMode?: 'api_key_or_token' | 'webhook_url'
    sheetsSpreadsheetId?: string
    sheetsSheetName?: string
    sheetsApiKeyOrToken?: string
    sheetsWebhookUrl?: string
    sheetsRowData?: string // JSON or columns
    // OAuth mode
    sheetsConnectionId?: string
    sheetsSpreadsheetTitle?: string
    sheetsColumns?: Array<{ column: string; value: string }>
    sheetsAutoMapFlow?: boolean
    sheetsLookupColumn?: string
    sheetsLookupValue?: string

    // Google Calendar Node Options
    calendarOperation?: 'create_event' | 'list_events'
    calendarAuthToken?: string
    calendarId?: string
    calendarSummary?: string
    calendarDescription?: string
    calendarStartTime?: string
    calendarEndTime?: string
    calendarAttendeeEmail?: string

    // Notion Node Options
    notionOperation?: 'create_page' | 'append_block' | 'query_database'
    notionApiKey?: string
    notionDatabaseId?: string
    notionPageId?: string
    notionPageTitle?: string
    notionPropertiesJson?: string
    notionContent?: string
  }
}

export interface ConditionNodeData extends BaseNodeData {
  conditionField?: string // e.g. 'message.text', 'contact.name', 'flow.response.choice'
  conditionType: ConditionOperator
  conditionValue: string
}

/**
 * "Attendre" node (n8n Wait equivalent), durable across requests:
 * - reply: waits for the contact's next WhatsApp message
 * - flow_response: waits for the WhatsApp Flow sent earlier in this run
 * Outputs: 'received' (main) and 'timeout'.
 */
export interface WaitNodeData extends BaseNodeData {
  waitFor: 'reply' | 'flow_response'
  timeoutMinutes?: number
  saveAs?: string // variable name for the reply text
}

export interface DelayNodeData extends BaseNodeData {
  delayMinutes: number
  delaySeconds?: number
}

export type BuilderNode = Node<BaseNodeData, BuilderNodeType>
export type BuilderEdge = Edge

export interface WorkflowExecutionContext {
  organizationId: string
  automationId?: string
  conversationId?: string
  contact: {
    id?: string
    name?: string
    phone: string
    tags?: string[]
  }
  message?: {
    id?: string
    text?: string
    type?: string
  }
  flowResponse?: Record<string, any>
  order?: Record<string, any>
  payment?: Record<string, any>
  variables?: Record<string, any>
  steps: Record<string, any>
  /** Set by the engine when a branch must wait (delay / reply / flow response). */
  pauses?: WorkflowPause[]
  runId?: string
  phoneNumberId?: string
  logs: Array<{
    nodeId: string
    nodeType: string
    action: string
    status: 'success' | 'failed' | 'skipped'
    output?: any
    error?: string
    timestamp: string
  }>
}

export interface WorkflowPause {
  kind: 'delay' | 'reply' | 'flow_response'
  nodeId: string
  /** ISO date: delay end, or timeout for reply / flow_response */
  resumeAt?: string
  flowToken?: string
  saveAs?: string
  nextNodeIds: string[]
  timeoutNodeIds: string[]
}
