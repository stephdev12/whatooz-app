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
