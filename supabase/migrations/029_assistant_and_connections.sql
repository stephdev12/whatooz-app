-- ============================================================
-- Migration 029: Automatic replies, AI connections (MCP), scheduled messages
-- ============================================================

-- 1. ASSISTANT: one per organization ------------------------------------------
CREATE TABLE IF NOT EXISTS assistant_settings (
  organization_id UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  provider TEXT NOT NULL DEFAULT 'gemini',
  model TEXT,
  base_url TEXT,
  api_key_encrypted TEXT,
  instructions TEXT NOT NULL DEFAULT '',
  knowledge TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT 'chaleureux',
  active_when TEXT NOT NULL DEFAULT 'always',   -- always | outside_hours
  open_from TEXT NOT NULL DEFAULT '08:00',
  open_to TEXT NOT NULL DEFAULT '18:00',
  timezone TEXT NOT NULL DEFAULT 'Africa/Douala',
  can_sell BOOLEAN NOT NULL DEFAULT FALSE,      -- may create orders and payment links
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE assistant_settings ENABLE ROW LEVEL SECURITY; -- served by /api/assistant, never read directly

-- The assistant stays silent in a conversation until this date (a human took over)
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS assistant_paused_until TIMESTAMPTZ;
-- Given to the assistant by name: it answers there even when automatic replies are off
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS assistant_assigned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sent_by TEXT; -- assistant | automation | campaign | mcp | null (human)

-- 2. AI CONNECTIONS -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mcp_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  redirect_uris TEXT[] NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS mcp_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('oauth', 'key')),
  name TEXT NOT NULL,
  client_id TEXT REFERENCES mcp_clients(client_id) ON DELETE CASCADE,
  scopes TEXT[] NOT NULL,
  access_hash TEXT UNIQUE,
  access_expires_at TIMESTAMPTZ,
  refresh_hash TEXT UNIQUE,
  previous_refresh_hash TEXT UNIQUE,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mcp_connections_org ON mcp_connections(organization_id);
CREATE TABLE IF NOT EXISTS mcp_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES mcp_clients(client_id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scopes TEXT[] NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_calls (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  connection_id UUID REFERENCES mcp_connections(id) ON DELETE SET NULL,
  connection_name TEXT NOT NULL,
  tool TEXT NOT NULL,
  ok BOOLEAN NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mcp_calls_org ON mcp_calls(organization_id, created_at DESC);
-- Server only: hashes never leave the API
ALTER TABLE mcp_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE mcp_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE mcp_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE mcp_calls ENABLE ROW LEVEL SECURITY;

-- 3. MESSAGES TO SEND LATER -----------------------------------------------------
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  content_text TEXT NOT NULL,
  send_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',  -- scheduled | sending | sent | failed
  error_message TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_scheduled_messages_due ON scheduled_messages(send_at) WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS idx_scheduled_messages_conversation ON scheduled_messages(conversation_id);
ALTER TABLE scheduled_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "scheduled_messages_select" ON scheduled_messages
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());

-- 4. AI AGENTS (previous system, replaced by the assistant): history kept, read-only
DROP POLICY IF EXISTS "Users can manage ai_agents of their org" ON ai_agents;
DROP POLICY IF EXISTS "Users can manage agent_prompt_versions of their org" ON agent_prompt_versions;
DROP POLICY IF EXISTS "Users can manage agent_tool_permissions of their org" ON agent_tool_permissions;
DROP POLICY IF EXISTS "Users can view agent_conversation_state" ON agent_conversation_state;
DROP POLICY IF EXISTS "Users can view agent_tool_calls" ON agent_tool_calls;

-- 5. ACTIVITY PER DAY, for the home page and the analytics tool ------------------
CREATE OR REPLACE FUNCTION activity_by_day(p_org UUID, p_days INTEGER, p_timezone TEXT DEFAULT 'Africa/Douala')
RETURNS TABLE (day DATE, received BIGINT, sent BIGINT, by_assistant BIGINT, new_contacts BIGINT, revenue NUMERIC)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH days AS (
    SELECT generate_series((NOW() AT TIME ZONE p_timezone)::date - (LEAST(p_days, 366) - 1),
                           (NOW() AT TIME ZONE p_timezone)::date, '1 day')::date AS day
  ), m AS (
    SELECT (created_at AT TIME ZONE p_timezone)::date AS day,
           count(*) FILTER (WHERE direction = 'inbound') AS received,
           count(*) FILTER (WHERE direction = 'outbound') AS sent,
           count(*) FILTER (WHERE sent_by = 'assistant') AS by_assistant
      FROM messages WHERE organization_id = p_org AND created_at > NOW() - make_interval(days => LEAST(p_days, 366) + 1)
     GROUP BY 1
  ), c AS (
    SELECT (created_at AT TIME ZONE p_timezone)::date AS day, count(*) AS n
      FROM contacts WHERE organization_id = p_org AND created_at > NOW() - make_interval(days => LEAST(p_days, 366) + 1)
     GROUP BY 1
  ), o AS (
    SELECT (created_at AT TIME ZONE p_timezone)::date AS day, sum(total_amount) AS total
      FROM orders WHERE organization_id = p_org AND payment_status = 'PAID'
       AND created_at > NOW() - make_interval(days => LEAST(p_days, 366) + 1)
     GROUP BY 1
  )
  SELECT d.day, COALESCE(m.received, 0), COALESCE(m.sent, 0), COALESCE(m.by_assistant, 0), COALESCE(c.n, 0), COALESCE(o.total, 0)
    FROM days d LEFT JOIN m ON m.day = d.day LEFT JOIN c ON c.day = d.day LEFT JOIN o ON o.day = d.day
   ORDER BY d.day;
$$;
REVOKE EXECUTE ON FUNCTION activity_by_day(UUID, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION activity_by_day(UUID, INTEGER, TEXT) TO service_role;

-- Lets the app run counters without loading rows
CREATE OR REPLACE FUNCTION increment_automation_executions(p_automation_id UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE automations SET executions_count = COALESCE(executions_count, 0) + 1 WHERE id = p_automation_id;
$$;
REVOKE EXECUTE ON FUNCTION increment_automation_executions(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION increment_automation_executions(UUID) TO service_role;

-- Automations: changes to a live automation wait here until they are published
ALTER TABLE automations ADD COLUMN IF NOT EXISTS draft jsonb;

-- Forms: every answer knows its form, those received before too
UPDATE flow_responses
   SET meta_flow_id = COALESCE(meta_flow_id, substring(response_data->>'flow_token' from '^([0-9]+)_'))
 WHERE flow_id IS NULL AND response_data ? 'flow_token';
UPDATE flow_responses r SET flow_id = f.id
  FROM whatsapp_flows f
 WHERE r.flow_id IS NULL AND f.meta_flow_id = r.meta_flow_id AND f.organization_id = r.organization_id;
CREATE INDEX IF NOT EXISTS idx_flow_responses_flow ON flow_responses (flow_id, created_at DESC);

-- 6. WITHDRAWALS AND PAYMENTS TO CHECK: someone decides, the ledger follows --------
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS method TEXT;

-- Paid: the amount leaves for good. Refused: it comes back to the balance.
CREATE OR REPLACE FUNCTION settle_withdrawal(p_id UUID, p_paid BOOLEAN, p_note TEXT DEFAULT NULL)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_w withdrawals%ROWTYPE;
  v_wallet wallets%ROWTYPE;
BEGIN
  SELECT * INTO v_w FROM withdrawals WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_w.status <> 'PENDING' THEN RETURN 'already_applied'; END IF;
  SELECT * INTO v_wallet FROM wallets WHERE id = v_w.wallet_id FOR UPDATE;

  UPDATE wallets
     SET pending_balance = GREATEST(COALESCE(pending_balance, 0) - v_w.amount, 0),
         available_balance = available_balance + CASE WHEN p_paid THEN 0 ELSE v_w.amount END,
         updated_at = NOW()
   WHERE id = v_wallet.id;
  UPDATE withdrawals
     SET status = CASE WHEN p_paid THEN 'COMPLETED' ELSE 'FAILED' END,
         provider_reference = CASE WHEN p_paid THEN p_note ELSE provider_reference END,
         failure_reason = CASE WHEN p_paid THEN NULL ELSE p_note END,
         completed_at = NOW(), updated_at = NOW()
   WHERE id = p_id;
  UPDATE wallet_transactions SET status = CASE WHEN p_paid THEN 'COMPLETED' ELSE 'FAILED' END
   WHERE reference_type = 'withdrawal' AND reference_id = p_id AND type = 'WITHDRAWAL';
  IF NOT p_paid THEN
    INSERT INTO wallet_transactions (wallet_id, type, amount, direction, reference_type, reference_id,
                                     balance_before, balance_after, status, idempotency_key, metadata)
    VALUES (v_wallet.id, 'REFUND', v_w.amount, 'CREDIT', 'withdrawal', p_id, v_wallet.available_balance,
            v_wallet.available_balance + v_w.amount, 'COMPLETED', 'refund:' || p_id, jsonb_build_object('reason', p_note));
  END IF;
  RETURN CASE WHEN p_paid THEN 'paid' ELSE 'refunded' END;
END;
$$;
REVOKE EXECUTE ON FUNCTION settle_withdrawal(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION settle_withdrawal(UUID, BOOLEAN, TEXT) TO service_role;

-- A payment kept aside (wrong amount, order already paid): give it to the shop, or close it.
CREATE OR REPLACE FUNCTION resolve_payment_review(p_tx_id UUID, p_credit BOOLEAN, p_fee_rate DECIMAL DEFAULT 0.025)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tx payment_transactions%ROWTYPE;
  v_wallet wallets%ROWTYPE;
  v_paid DECIMAL;
  v_net DECIMAL;
BEGIN
  SELECT * INTO v_tx FROM payment_transactions WHERE id = p_tx_id FOR UPDATE;
  IF NOT FOUND OR v_tx.status <> 'review' THEN RETURN 'already_applied'; END IF;
  IF NOT p_credit THEN
    UPDATE payment_transactions SET status = 'closed', updated_at = NOW() WHERE id = p_tx_id;
    UPDATE orders SET payment_status = 'PENDING', updated_at = NOW() WHERE id = v_tx.order_id AND payment_status = 'REVIEW';
    RETURN 'closed';
  END IF;

  v_paid := COALESCE((v_tx.metadata->>'paid_amount')::DECIMAL, v_tx.amount);
  IF v_paid <= 0 THEN RETURN 'nothing_paid'; END IF;
  v_net := v_paid - round(v_paid * p_fee_rate);
  INSERT INTO wallets (organization_id, available_balance) VALUES (v_tx.organization_id, 0)
  ON CONFLICT (organization_id) DO NOTHING;
  SELECT * INTO v_wallet FROM wallets WHERE organization_id = v_tx.organization_id FOR UPDATE;
  UPDATE wallets SET available_balance = available_balance + v_net, updated_at = NOW() WHERE id = v_wallet.id;
  INSERT INTO wallet_transactions (wallet_id, type, amount, direction, reference_type, reference_id,
                                   balance_before, balance_after, status, idempotency_key, metadata)
  VALUES (v_wallet.id, 'SALE', v_net, 'CREDIT', 'order', v_tx.order_id, v_wallet.available_balance,
          v_wallet.available_balance + v_net, 'COMPLETED', 'sale:' || v_tx.id,
          jsonb_build_object('gross_amount', v_paid, 'fee_amount', v_paid - v_net, 'reviewed', TRUE));
  UPDATE payment_transactions SET status = 'paid', updated_at = NOW() WHERE id = p_tx_id;
  UPDATE orders SET payment_status = 'PAID',
                    status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' ELSE status END, updated_at = NOW()
   WHERE id = v_tx.order_id;
  RETURN 'credited';
END;
$$;
REVOKE EXECUTE ON FUNCTION resolve_payment_review(UUID, BOOLEAN, DECIMAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION resolve_payment_review(UUID, BOOLEAN, DECIMAL) TO service_role;

-- Shop colour: none until the merchant picks one
ALTER TABLE organizations ALTER COLUMN theme_color DROP DEFAULT;
UPDATE organizations SET theme_color = NULL WHERE theme_color = '#4f46e5';

-- 7. PLATFORM OVERVIEW, for the administration page: one row per workspace -------
CREATE OR REPLACE FUNCTION platform_overview()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) FROM (
    SELECT o.id, o.name, o.logo_url, o.created_at,
           p.full_name AS owner_name, p.email AS owner_email,
           (SELECT count(*) FROM organization_members m WHERE m.organization_id = o.id) AS members,
           (SELECT count(*) FROM whatsapp_config w WHERE w.organization_id = o.id AND w.connected) AS numbers,
           COALESCE(s.sales, 0) AS sales, COALESCE(s.sales_30d, 0) AS sales_30d, COALESCE(s.paid_orders, 0) AS paid_orders,
           (SELECT max(c.last_message_at) FROM conversations c WHERE c.organization_id = o.id) AS last_message_at,
           sub.status, sub.trial_ends_at, sub.current_period_end, pl.code AS plan_code
      FROM organizations o
      LEFT JOIN LATERAL (SELECT user_id FROM organization_members WHERE organization_id = o.id AND role = 'OWNER' ORDER BY created_at LIMIT 1) ow ON TRUE
      LEFT JOIN profiles p ON p.user_id = ow.user_id
      LEFT JOIN subscriptions sub ON sub.organization_id = o.id
      LEFT JOIN plans pl ON pl.id = sub.plan_id
      LEFT JOIN LATERAL (
        SELECT sum(total_amount) AS sales, count(*) AS paid_orders,
               sum(total_amount) FILTER (WHERE created_at > NOW() - INTERVAL '30 days') AS sales_30d
          FROM orders WHERE organization_id = o.id AND payment_status = 'PAID') s ON TRUE
  ) r;
$$;
REVOKE EXECUTE ON FUNCTION platform_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION platform_overview() TO service_role;
