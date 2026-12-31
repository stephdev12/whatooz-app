import { supabaseAdmin } from '@/lib/supabase/admin'

/** Client address as set by the hosting proxy (first hop of x-forwarded-for). */
export function clientIp(req: Request) {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown'
}

/**
 * Shared fixed-window limiter (works across serverless instances).
 * Returns false when `key` was used more than `max` times in the last `windowSeconds`.
 * If the counter is unavailable the request goes through: it must never take the product down.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc('hit_rate_limit', {
    p_key: key.slice(0, 200),
    p_max: max,
    p_window_seconds: windowSeconds,
  })
  if (error) {
    console.error('[RateLimit]', error.message)
    return true
  }
  return data !== false
}
