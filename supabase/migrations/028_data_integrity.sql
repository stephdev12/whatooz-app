-- ============================================================
-- Migration 028: Data integrity
-- * Profile privileges are server-managed
-- * Secrets (tokens, private keys) are never readable by the browser
-- * Orders / payments are read-only for clients, settled atomically
-- * Each Meta message is processed once
-- * New access codes for every organization
-- ============================================================

-- 1. PROFILES ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION protect_profile_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.platform_role := 'USER';
    ELSE
      NEW.platform_role := OLD.platform_role;
      NEW.user_id := OLD.user_id;
      NEW.email := OLD.email;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_fields ON profiles;
CREATE TRIGGER protect_profile_fields
  BEFORE INSERT OR UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION protect_profile_fields();

DROP POLICY IF EXISTS "profiles_update" ON profiles;
CREATE POLICY "profiles_update" ON profiles
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Only the account declared in src/lib/admin.ts keeps the platform role.
UPDATE profiles SET platform_role = 'USER'
 WHERE platform_role = 'PLATFORM_ADMIN'
   AND user_id NOT IN (SELECT id FROM auth.users WHERE lower(email) = 'stephaneboyce@gmail.com');

ALTER FUNCTION is_platform_admin() SET search_path = public;
ALTER FUNCTION get_user_organizations() SET search_path = public;

-- 2. SECRETS STAY ON THE SERVER ---------------------------------------------
DROP POLICY IF EXISTS "whatsapp_config_all" ON whatsapp_config;
CREATE POLICY "whatsapp_config_select" ON whatsapp_config
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());
REVOKE ALL ON whatsapp_config FROM anon, authenticated;
GRANT SELECT (id, organization_id, phone_number_id, waba_id, display_phone_number, verified_name,
              quality_rating, connected, phone_label, is_default, status, created_at, updated_at)
  ON whatsapp_config TO authenticated;

DROP POLICY IF EXISTS "Users can manage their organization's endpoint configs" ON flow_endpoint_configs;
REVOKE ALL ON flow_endpoint_configs FROM anon, authenticated;
GRANT SELECT (id, organization_id, flow_id, public_key_pem, is_active, created_at, updated_at)
  ON flow_endpoint_configs TO authenticated;

-- 3. MONEY: READ-ONLY FOR CLIENTS -------------------------------------------
DROP POLICY IF EXISTS "payment_transactions_all" ON payment_transactions;
CREATE POLICY "payment_transactions_select" ON payment_transactions
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

DROP POLICY IF EXISTS "orders_all" ON orders;
CREATE POLICY "orders_select" ON orders
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

DROP POLICY IF EXISTS "order_items_all" ON order_items;
CREATE POLICY "order_items_select" ON order_items
  FOR SELECT USING (order_id IN (SELECT id FROM orders));

DROP POLICY IF EXISTS "commerce_events_all" ON commerce_events;
CREATE POLICY "commerce_events_select" ON commerce_events
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

DROP POLICY IF EXISTS "meta_webhook_events_all" ON meta_webhook_events;
CREATE POLICY "meta_webhook_events_select" ON meta_webhook_events
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

DROP POLICY IF EXISTS "Users can view ai_usage" ON ai_usage;
CREATE POLICY "ai_usage_select" ON ai_usage
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

-- 4. ATOMIC SETTLEMENT ------------------------------------------------------
-- The merchant is credited with what the customer really paid, once per
-- provider session, and only when it covers the order.
CREATE OR REPLACE FUNCTION settle_order_payment(
  p_tx_id UUID, p_paid_amount DECIMAL DEFAULT NULL, p_paid_currency TEXT DEFAULT NULL,
  p_fee_rate DECIMAL DEFAULT 0.025
) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tx payment_transactions%ROWTYPE;
  v_order orders%ROWTYPE;
  v_wallet wallets%ROWTYPE;
  v_paid DECIMAL;
  v_fee DECIMAL;
  v_net DECIMAL;
BEGIN
  SELECT * INTO v_tx FROM payment_transactions WHERE id = p_tx_id FOR UPDATE;
  IF NOT FOUND OR v_tx.status <> 'pending' THEN RETURN 'already_applied'; END IF;
  IF v_tx.provider_transaction_id IS NULL THEN RETURN 'missing_session'; END IF;

  -- One provider session can only ever settle one transaction
  PERFORM pg_advisory_xact_lock(hashtext(v_tx.provider || ':' || v_tx.provider_transaction_id));
  IF EXISTS (SELECT 1 FROM payment_transactions
              WHERE provider = v_tx.provider AND provider_transaction_id = v_tx.provider_transaction_id
                AND id <> v_tx.id AND status = 'paid') THEN
    UPDATE payment_transactions SET status = 'duplicate', updated_at = NOW() WHERE id = v_tx.id;
    RETURN 'duplicate_session';
  END IF;

  SELECT * INTO v_order FROM orders
   WHERE id = v_tx.order_id AND organization_id = v_tx.organization_id FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE payment_transactions SET status = 'review', updated_at = NOW() WHERE id = v_tx.id;
    RETURN 'order_not_found';
  END IF;

  -- Only an amount confirmed by the provider counts. Without one, a person decides.
  v_paid := p_paid_amount;
  IF v_paid IS NULL
     OR v_paid <= 0
     OR v_paid < v_order.total_amount
     OR v_tx.amount < v_order.total_amount
     OR upper(COALESCE(p_paid_currency, v_tx.currency)) <> upper(v_order.currency) THEN
    UPDATE payment_transactions
       SET status = 'review', updated_at = NOW(),
           metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
             'review_reason', CASE WHEN v_paid IS NULL THEN 'amount_unknown' ELSE 'amount_mismatch' END, 'paid_amount', v_paid, 'order_amount', v_order.total_amount)
     WHERE id = v_tx.id;
    -- An order already paid another way stays paid
    UPDATE orders SET payment_status = 'REVIEW', updated_at = NOW() WHERE id = v_order.id AND payment_status <> 'PAID';
    RETURN 'amount_mismatch';
  END IF;

  IF v_order.payment_status = 'PAID' THEN
    UPDATE payment_transactions SET status = 'review', updated_at = NOW(),
           metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('review_reason', 'order_already_paid', 'paid_amount', v_paid)
     WHERE id = v_tx.id;
    RETURN 'order_already_paid';
  END IF;

  v_fee := round(v_paid * p_fee_rate);
  v_net := v_paid - v_fee;

  INSERT INTO wallets (organization_id, available_balance) VALUES (v_tx.organization_id, 0)
  ON CONFLICT (organization_id) DO NOTHING;
  SELECT * INTO v_wallet FROM wallets WHERE organization_id = v_tx.organization_id FOR UPDATE;
  UPDATE wallets SET available_balance = available_balance + v_net, updated_at = NOW() WHERE id = v_wallet.id;

  INSERT INTO wallet_transactions (wallet_id, type, amount, direction, reference_type, reference_id,
                                   balance_before, balance_after, status, idempotency_key, metadata)
  VALUES (v_wallet.id, 'SALE', v_net, 'CREDIT', 'order', v_order.id,
          v_wallet.available_balance, v_wallet.available_balance + v_net, 'COMPLETED', 'sale:' || v_tx.id,
          jsonb_build_object('gross_amount', v_paid, 'fee_amount', v_fee, 'saspay_session', v_tx.provider_transaction_id));

  UPDATE payment_transactions SET status = 'paid', updated_at = NOW() WHERE id = v_tx.id;
  UPDATE orders SET payment_status = 'PAID',
                    status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' ELSE status END,
                    payment_reference = v_tx.provider_transaction_id, updated_at = NOW()
   WHERE id = v_order.id;
  RETURN 'paid';
END;
$$;
REVOKE EXECUTE ON FUNCTION settle_order_payment(UUID, DECIMAL, TEXT, DECIMAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION settle_order_payment(UUID, DECIMAL, TEXT, DECIMAL) TO service_role;

-- Plan payments: same rule, the amount really collected is kept and a gap goes to review
ALTER TABLE subscription_checkouts ADD COLUMN IF NOT EXISTS paid_amount DECIMAL;
ALTER TABLE subscription_checkouts DROP CONSTRAINT IF EXISTS subscription_checkouts_status_check;
ALTER TABLE subscription_checkouts ADD CONSTRAINT subscription_checkouts_status_check
  CHECK (status IN ('pending', 'paid', 'failed', 'review', 'closed'));

-- 5. EACH META MESSAGE IS PROCESSED ONCE ------------------------------------
CREATE TABLE IF NOT EXISTS processed_messages (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  wamid TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, wamid)
);
ALTER TABLE processed_messages ENABLE ROW LEVEL SECURITY; -- server only
CREATE INDEX IF NOT EXISTS idx_processed_messages_created ON processed_messages(created_at);

-- 6. JOINING BY CODE needs a logged-in caller
CREATE OR REPLACE FUNCTION join_organization_by_code(p_access_code TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT id INTO v_org_id FROM organizations WHERE access_code = upper(trim(p_access_code));
  IF v_org_id IS NULL THEN RAISE EXCEPTION 'Code d''accès invalide ou expiré'; END IF;
  INSERT INTO organization_members (organization_id, user_id, role)
  VALUES (v_org_id, auth.uid(), 'AGENT')
  ON CONFLICT (organization_id, user_id) DO NOTHING;
  RETURN v_org_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION join_organization_by_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION join_organization_by_code(TEXT) TO authenticated;

-- 7. ACCESS CODES -----------------------------------------------------------
-- Longer codes, renewed for everybody: owners share the new one from the Team page.
ALTER TABLE organizations ALTER COLUMN access_code
  SET DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
UPDATE organizations SET access_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

-- 8. RATE LIMITS (shared by every serverless instance) ----------------------
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 1,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY; -- server only

CREATE OR REPLACE FUNCTION hit_rate_limit(p_key TEXT, p_max INTEGER, p_window_seconds INTEGER)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO rate_limits AS r (key) VALUES (p_key)
  ON CONFLICT (key) DO UPDATE SET
    hits = CASE WHEN r.window_start < NOW() - make_interval(secs => p_window_seconds) THEN 1 ELSE r.hits + 1 END,
    window_start = CASE WHEN r.window_start < NOW() - make_interval(secs => p_window_seconds) THEN NOW() ELSE r.window_start END
  RETURNING hits <= p_max;
$$;
REVOKE EXECUTE ON FUNCTION hit_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hit_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

-- 9. REAL DELIVERY TRACKING AND OPT-OUT -------------------------------------
ALTER TABLE messages ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES broadcast_campaigns(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS error_message TEXT;
CREATE INDEX IF NOT EXISTS idx_messages_campaign ON messages(campaign_id) WHERE campaign_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_wamid ON messages(wamid);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS marketing_opt_out BOOLEAN NOT NULL DEFAULT FALSE;

-- Status updates arrive out of order: a message never goes back from "read" to "delivered".
CREATE OR REPLACE FUNCTION apply_message_status(p_phone_number_id TEXT, p_wamid TEXT, p_status TEXT, p_error TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE messages m SET status = p_status, error_message = COALESCE(p_error, m.error_message)
   WHERE m.wamid = p_wamid
     AND m.organization_id IN (SELECT organization_id FROM whatsapp_config WHERE phone_number_id = p_phone_number_id)
     AND (p_status = 'failed'
          OR COALESCE(array_position(ARRAY['pending','sent','delivered','read'], m.status), 0)
             < COALESCE(array_position(ARRAY['pending','sent','delivered','read'], p_status), 0));
$$;
REVOKE EXECUTE ON FUNCTION apply_message_status(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION apply_message_status(TEXT, TEXT, TEXT, TEXT) TO service_role;

-- 10. CAMPAIGNS: one sender at a time, resumable, on the merchant's clock ----
ALTER TABLE broadcast_campaigns ADD COLUMN IF NOT EXISTS run_started_at TIMESTAMPTZ;
ALTER TABLE broadcast_campaigns ADD COLUMN IF NOT EXISTS error_message TEXT;
ALTER TABLE broadcast_campaigns ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT 'app'; -- app | mcp

DROP POLICY IF EXISTS "broadcast_campaigns_org_access" ON broadcast_campaigns;
CREATE POLICY "broadcast_campaigns_select" ON broadcast_campaigns
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());
CREATE POLICY "broadcast_campaigns_delete" ON broadcast_campaigns
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM organization_members m
             WHERE m.organization_id = broadcast_campaigns.organization_id AND m.user_id = auth.uid()
               AND m.role IN ('OWNER', 'ADMIN', 'MANAGER'))
    OR is_platform_admin());

-- Takes a campaign for sending. A run left without heartbeat for 3 minutes is resumed.
CREATE OR REPLACE FUNCTION claim_campaign(p_id UUID, p_new_run BOOLEAN DEFAULT TRUE)
RETURNS SETOF broadcast_campaigns LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE broadcast_campaigns SET
    run_started_at = CASE WHEN status = 'sending' AND run_started_at IS NOT NULL THEN run_started_at ELSE NOW() END,
    status = 'sending', error_message = NULL, updated_at = NOW()
  WHERE id = p_id
    AND ((p_new_run AND status <> 'sending')
         OR (status = 'sending' AND (run_started_at IS NULL OR updated_at < NOW() - INTERVAL '3 minutes')))
  RETURNING *;
$$;
REVOKE EXECUTE ON FUNCTION claim_campaign(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_campaign(UUID, BOOLEAN) TO service_role;

-- Real figures of the last run, from the delivery statuses sent back by Meta
CREATE OR REPLACE FUNCTION campaign_stats(p_ids UUID[])
RETURNS TABLE (campaign_id UUID, sent BIGINT, delivered BIGINT, read BIGINT, failed BIGINT)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT m.campaign_id,
         count(*) FILTER (WHERE m.status IN ('sent','delivered','read')),
         count(*) FILTER (WHERE m.status IN ('delivered','read')),
         count(*) FILTER (WHERE m.status = 'read'),
         count(*) FILTER (WHERE m.status = 'failed')
    FROM messages m JOIN broadcast_campaigns c ON c.id = m.campaign_id
   WHERE m.campaign_id = ANY(p_ids) AND m.created_at >= COALESCE(c.run_started_at, c.created_at)
   GROUP BY m.campaign_id;
$$;

-- 11. SCHEDULER ---------------------------------------------------------------
-- The app wakes its own scheduler on activity; this lock keeps it to one run per minute.
CREATE TABLE IF NOT EXISTS scheduler_locks (name TEXT PRIMARY KEY, last_run TIMESTAMPTZ NOT NULL DEFAULT NOW());
ALTER TABLE scheduler_locks ENABLE ROW LEVEL SECURITY; -- server only
CREATE OR REPLACE FUNCTION claim_tick(p_name TEXT, p_every_seconds INTEGER)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO scheduler_locks AS l (name) VALUES (p_name)
  ON CONFLICT (name) DO UPDATE SET last_run = NOW()
   WHERE l.last_run < NOW() - make_interval(secs => p_every_seconds);
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION claim_tick(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_tick(TEXT, INTEGER) TO service_role;
