-- ============================================================
-- Migration 026: Durable workflow executions (n8n-like)
-- workflow_runs  : one row per execution (history / "Exécutions" tab)
-- workflow_waits : paused branches (delay, wait for reply, wait for
--                  WhatsApp Flow response), resumed by the webhook or
--                  by the scheduler (see src/lib/automations/runtime.ts)
-- ============================================================
CREATE TABLE IF NOT EXISTS workflow_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  automation_id UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id UUID,
  contact_id UUID,
  contact_phone TEXT,
  trigger_type TEXT,
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'waiting', 'completed', 'failed', 'cancelled')),
  is_test BOOLEAN NOT NULL DEFAULT false,
  logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_automation ON workflow_runs(automation_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_org ON workflow_runs(organization_id, started_at DESC);

CREATE TABLE IF NOT EXISTS workflow_waits (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  run_id UUID NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
  automation_id UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id UUID,
  node_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('delay', 'reply', 'flow_response')),
  flow_token TEXT,
  save_as TEXT,
  resume_at TIMESTAMPTZ,
  next_node_ids TEXT[] NOT NULL DEFAULT '{}',
  timeout_node_ids TEXT[] NOT NULL DEFAULT '{}',
  context JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'processing', 'resumed', 'timeout', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resumed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_workflow_waits_due ON workflow_waits(status, resume_at);
CREATE INDEX IF NOT EXISTS idx_workflow_waits_conv ON workflow_waits(conversation_id, status, kind);
CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_waits_flow_token ON workflow_waits(flow_token) WHERE flow_token IS NOT NULL;

ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_waits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "workflow_runs_select" ON workflow_runs;
CREATE POLICY "workflow_runs_select" ON workflow_runs
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());
DROP POLICY IF EXISTS "workflow_waits_select" ON workflow_waits;
CREATE POLICY "workflow_waits_select" ON workflow_waits
  FOR SELECT USING (organization_id IN (SELECT get_user_organizations()) OR is_platform_admin());
