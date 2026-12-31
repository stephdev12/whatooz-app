-- ============================================================
-- Migration 024: SasPay subscription checkouts (reconciliation)
-- SasPay webhooks carry a transaction id, not our checkout session:
-- every checkout we create is recorded here and reconciled against
-- GET /checkout-sessions/{id}/status/ (see src/lib/payments/reconcile.ts).
-- ============================================================
CREATE TABLE IF NOT EXISTS subscription_checkouts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id TEXT NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES plans(id),
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  transaction_id TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_subscription_checkouts_pending
  ON subscription_checkouts(status, created_at DESC);

ALTER TABLE subscription_checkouts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "subscription_checkouts_select" ON subscription_checkouts;
CREATE POLICY "subscription_checkouts_select" ON subscription_checkouts
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

CREATE INDEX IF NOT EXISTS idx_payment_transactions_pending
  ON payment_transactions(provider, status, created_at DESC);
