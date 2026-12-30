import crypto from 'crypto'

/**
 * SasPay REST client — follows https://docs.saspay.me (OpenAPI is the source of truth).
 * Base URL: https://api.saspay.me/api/v1 (live) / https://sandbox-api.saspay.me/api/v1 (sandbox)
 * Auth: Authorization: Bearer sk_live_... | sk_test_...
 * Envelope: { success, data, code } | { success: false, error, code }
 */
export const SASPAY_BASE_URL =
  process.env.SASPAY_API_BASE_URL ||
  (process.env.SASPAY_API_KEY?.startsWith('sk_test_')
    ? 'https://sandbox-api.saspay.me/api/v1'
    : 'https://api.saspay.me/api/v1')

export class SasPayError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function saspayRequest<T = any>(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string } = {}
): Promise<T> {
  const key = process.env.SASPAY_API_KEY
  if (!key) throw new SasPayError('SASPAY_API_KEY is not configured', 500, 'not_configured')

  const res = await fetch(`${SASPAY_BASE_URL}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.idempotencyKey ? { 'Idempotency-Key': init.idempotencyKey } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  })

  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || json?.success === false) {
    const err = json?.error
    const message =
      typeof err?.message === 'string'
        ? err.message
        : err
          ? JSON.stringify(err)
          : `SasPay HTTP ${res.status}`
    throw new SasPayError(message, res.status, err?.code)
  }
  return (json?.data ?? json) as T
}

export interface CheckoutSession {
  id: string
  checkout_url: string
  status: string
}

export function createCheckoutSession(input: {
  amount: number
  currency?: string
  description: string
  customer_email: string
  customer_name: string
  customer_phone?: string
  return_url?: string
  metadata?: Record<string, unknown>
  idempotencyKey?: string
}): Promise<CheckoutSession> {
  const { idempotencyKey, ...body } = input
  return saspayRequest<CheckoutSession>('/checkout-sessions/', {
    method: 'POST',
    idempotencyKey,
    body: { ...body, amount: input.amount.toFixed(2), currency: input.currency ?? 'XOF' },
  })
}

export type NormalizedStatus = 'paid' | 'failed' | 'pending'

export interface CheckoutState {
  status: NormalizedStatus
  transactionId: string | null
  /** Amount SasPay says it collected, or null when the response does not carry one. */
  amount: number | null
  currency: string | null
}

const toAmount = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * GET /checkout-sessions/{id}/status/ — SasPay re-checks the gateway before answering,
 * so this is the trusted source for the payment state.
 */
export async function getCheckoutStatus(sessionId: string): Promise<CheckoutState> {
  const raw = await saspayRequest<any>(`/checkout-sessions/${encodeURIComponent(sessionId)}/status/`)
  const s = String(raw?.status ?? '').toUpperCase()
  const t = String(raw?.transaction_status ?? '').toUpperCase()
  const status: NormalizedStatus =
    s === 'PAID' || t === 'SUCCESS'
      ? 'paid'
      : ['FAILED', 'CANCELLED', 'EXPIRED'].includes(s) || ['FAILED', 'CANCELLED'].includes(t)
        ? 'failed'
        : 'pending'
  return {
    status,
    transactionId: raw?.transaction_id ?? null,
    amount: toAmount(raw?.amount),
    currency: raw?.currency ? String(raw.currency).toUpperCase() : null,
  }
}

/**
 * Webhook signature (docs.saspay.me/api-reference/webhooks):
 * X-Webhook-Signature = hex(HMAC_SHA256(signing_secret, `${X-Webhook-Timestamp}.${rawBody}`)),
 * timestamp must be within 5 minutes.
 */
export function verifySaspayWebhook(rawBody: string, headers: Headers): boolean {
  const secret = process.env.SASPAY_WEBHOOK_SECRET
  if (!secret) {
    console.error('[SasPay] SASPAY_WEBHOOK_SECRET is not set — rejecting webhook')
    return false
  }
  const signature = headers.get('x-webhook-signature') ?? ''
  const timestamp = headers.get('x-webhook-timestamp') ?? ''
  const ts = Number(timestamp)
  if (!signature || !Number.isFinite(ts)) return false
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return false

  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')
  const a = Buffer.from(signature.toLowerCase())
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
