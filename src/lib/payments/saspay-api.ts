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
  /** What SasPay really collected before its own fees, in the currency asked for. Null: SasPay could not confirm it. */
  amount: number | null
}

const CFA = ['XOF', 'XAF'] // same value: both are pegged to the euro at the same rate
const CONVERSION_GAP = 0.02 // rates move a little between the payment and this check

/**
 * Amount of a transaction, in the currency of the checkout. SasPay converts by itself when the payer
 * uses another currency (cards are always in USD), so the amount is brought back with its own rate.
 */
export function collectedAmount(
  transaction: { requested_amount?: unknown; currency?: unknown },
  asked: { amount: number; currency: string },
  rates: { from_currency?: string; to_currency?: string; rate?: unknown }[] = []
): number | null {
  const paid = Number(transaction.requested_amount || NaN)
  const from = asked.currency.toUpperCase()
  const to = String(transaction.currency ?? '').toUpperCase()
  if (!Number.isFinite(paid) || !to) return null
  if (to === from) return paid
  const rate = CFA.includes(from) && CFA.includes(to) ? 1 : Number(rates.find((r) => r.from_currency === from && r.to_currency === to)?.rate)
  if (!(rate > 0)) return null
  const amount = paid / rate
  return Math.abs(amount - asked.amount) <= asked.amount * CONVERSION_GAP ? asked.amount : Math.round(amount)
}

/** GET /payments/{id}/verify/ — the only answer that carries the amount. */
async function readCollected(transactionId: string, asked: { amount: number; currency: string }) {
  try {
    const tx = await saspayRequest<any>(`/payments/${encodeURIComponent(transactionId)}/verify/`)
    if (String(tx?.status).toUpperCase() !== 'SUCCESS' || tx?.flow_direction === 'OUTBOUND') return null
    const direct = collectedAmount(tx, asked)
    if (direct !== null || !tx?.currency) return direct
    const rates = await saspayRequest<any>('/exchange-rates/?page_size=100')
    return collectedAmount(tx, asked, rates?.results ?? [])
  } catch (e) {
    // A refusal will not change by asking again: a person decides. Anything else is retried later.
    if (e instanceof SasPayError && e.status >= 400 && e.status < 500 && e.status !== 429) {
      console.error(`[SasPay] amount of ${transactionId} refused:`, e.message)
      return null
    }
    throw e
  }
}

/**
 * GET /checkout-sessions/{id}/status/ — SasPay re-checks the gateway before answering,
 * so this is the trusted source for the payment state. It says nothing about the amount,
 * which is read from the transaction itself.
 */
export async function getCheckoutStatus(sessionId: string, asked: { amount: number; currency: string }): Promise<CheckoutState> {
  const raw = await saspayRequest<any>(`/checkout-sessions/${encodeURIComponent(sessionId)}/status/`)
  const s = String(raw?.status ?? '').toUpperCase()
  const t = String(raw?.transaction_status ?? '').toUpperCase()
  const transactionId: string | null = raw?.transaction_id ?? null
  if (s === 'PAID' || t === 'SUCCESS') return { status: 'paid', transactionId, amount: transactionId ? await readCollected(transactionId, asked) : null }
  const failed = ['FAILED', 'CANCELLED', 'EXPIRED'].includes(s) || ['FAILED', 'CANCELLED'].includes(t)
  return { status: failed ? 'failed' : 'pending', transactionId, amount: null }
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
