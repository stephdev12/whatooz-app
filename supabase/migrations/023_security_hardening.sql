-- ============================================================
-- Migration 023: Security hardening
-- * Role-aware RLS helper
-- * Organizations no longer publicly readable (access_code leak)
-- * Money / billing / membership tables become read-only for clients
--   (all writes go through server routes using the service role)
-- * Wallet RPCs locked to service_role, fixed column names, atomic withdrawal
-- * 2FA brute-force protection
-- ============================================================

-- 1. ROLE HELPER ------------------------------------------------------------
CREATE OR REPLACE FUNCTION has_org_role(p_org_id UUID, p_min_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM organization_members
    WHERE organization_id = p_org_id
      AND user_id = auth.uid()
      AND (CASE role WHEN 'OWNER' THEN 4 WHEN 'ADMIN' THEN 3 WHEN 'MANAGER' THEN 2
                     WHEN 'AGENT' THEN 1 ELSE 0 END)
       >= (CASE p_min_role WHEN 'OWNER' THEN 4 WHEN 'ADMIN' THEN 3 WHEN 'MANAGER' THEN 2
                     WHEN 'AGENT' THEN 1 ELSE 0 END)
  ) OR is_platform_admin();
$$;

-- 2. ORGANIZATIONS ----------------------------------------------------------
-- Public shop pages now read through the server (explicit public columns).
DROP POLICY IF EXISTS "public_read_organizations" ON organizations;
DROP POLICY IF EXISTS "organizations_access" ON organizations;
DROP POLICY IF EXISTS "orgs_update" ON organizations;

CREATE POLICY "organizations_select" ON organizations
  FOR SELECT USING (id IN (SELECT get_user_organizations()) OR is_platform_admin());
CREATE POLICY "organizations_update_admin" ON organizations
  FOR UPDATE USING (has_org_role(id, 'ADMIN')) WITH CHECK (has_org_role(id, 'ADMIN'));
-- INSERT via create_organization() RPC, DELETE via server only.

-- 3. ORGANIZATION MEMBERS (prevent self role escalation) --------------------
DROP POLICY IF EXISTS "organization_members_access" ON organization_members;
CREATE POLICY "organization_members_select" ON organization_members
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

-- 4. BILLING & MONEY: read-only for clients ---------------------------------
DROP POLICY IF EXISTS "subscriptions_access" ON subscriptions;
CREATE POLICY "subscriptions_select" ON subscriptions
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

DROP POLICY IF EXISTS "wallets_all" ON wallets;
CREATE POLICY "wallets_select" ON wallets
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

DROP POLICY IF EXISTS "wallet_transactions_all" ON wallet_transactions;
CREATE POLICY "wallet_transactions_select" ON wallet_transactions
  FOR SELECT USING (
    wallet_id IN (SELECT id FROM wallets WHERE organization_id IN (SELECT get_user_organizations()))
    OR is_platform_admin()
  );

DROP POLICY IF EXISTS "withdrawals_all" ON withdrawals;
CREATE POLICY "withdrawals_select" ON withdrawals
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

-- 5. WALLET RPCs ------------------------------------------------------------
-- Old version referenced the renamed column `balance` and was callable by anon.
CREATE OR REPLACE FUNCTION increment_wallet_balance(org_id UUID, amount_to_add DECIMAL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF amount_to_add IS NULL OR amount_to_add <= 0 THEN
    RAISE EXCEPTION 'amount must be positive';
  END IF;
  INSERT INTO wallets (organization_id, available_balance)
  VALUES (org_id, amount_to_add)
  ON CONFLICT (organization_id)
  DO UPDATE SET available_balance = wallets.available_balance + amount_to_add,
                updated_at = NOW();
END;
$$;

-- Atomic withdrawal: row lock prevents double-spend under concurrent requests.
CREATE OR REPLACE FUNCTION request_withdrawal(
  p_org_id UUID, p_amount DECIMAL, p_phone TEXT, p_idempotency_key TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_wallet wallets%ROWTYPE;
  v_withdrawal_id UUID;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT';
  END IF;

  SELECT * INTO v_wallet FROM wallets WHERE organization_id = p_org_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'WALLET_NOT_FOUND'; END IF;
  IF v_wallet.available_balance < p_amount THEN RAISE EXCEPTION 'INSUFFICIENT_FUNDS'; END IF;

  UPDATE wallets
     SET available_balance = available_balance - p_amount,
         pending_balance = COALESCE(pending_balance, 0) + p_amount,
         updated_at = NOW()
   WHERE id = v_wallet.id;

  INSERT INTO withdrawals (organization_id, wallet_id, amount, provider, destination_phone, status, idempotency_key)
  VALUES (p_org_id, v_wallet.id, p_amount, 'saspay', p_phone, 'PENDING', p_idempotency_key)
  RETURNING id INTO v_withdrawal_id;

  INSERT INTO wallet_transactions (wallet_id, type, amount, direction, reference_type, reference_id,
                                   balance_before, balance_after, status)
  VALUES (v_wallet.id, 'WITHDRAWAL', p_amount, 'DEBIT', 'withdrawal', v_withdrawal_id,
          v_wallet.available_balance, v_wallet.available_balance - p_amount, 'PENDING');

  RETURN v_withdrawal_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION increment_wallet_balance(UUID, DECIMAL) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION request_withdrawal(UUID, DECIMAL, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION increment_wallet_balance(UUID, DECIMAL) TO service_role;
GRANT EXECUTE ON FUNCTION request_withdrawal(UUID, DECIMAL, TEXT, TEXT) TO service_role;

-- create_organization must have a logged-in caller.
CREATE OR REPLACE FUNCTION create_organization(org_name TEXT, org_slug TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  INSERT INTO organizations (name, slug) VALUES (org_name, org_slug) RETURNING id INTO v_org_id;
  INSERT INTO organization_members (organization_id, user_id, role) VALUES (v_org_id, auth.uid(), 'OWNER');
  RETURN v_org_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION create_organization(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_organization(TEXT, TEXT) TO authenticated;

-- Idempotency for subscription payments (webhook replay protection)
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS last_payment_reference TEXT;

-- 6. 2FA brute-force protection ---------------------------------------------
ALTER TABLE verification_codes ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_verification_codes_phone ON verification_codes(phone, created_at DESC);
