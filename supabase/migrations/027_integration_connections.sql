-- ============================================================
-- Migration 027: OAuth integration connections (Google Sheets...)
-- Tokens are AES-256-GCM encrypted (ENCRYPTION_KEY) and never sent
-- to the browser: the client only sees id / provider / account_email.
-- ============================================================
CREATE TABLE IF NOT EXISTS integration_connections (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google')),
  account_email TEXT,
  scopes TEXT,
  access_token_encrypted TEXT,
  refresh_token_encrypted TEXT,
  expires_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'error')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, provider, account_email)
);
ALTER TABLE integration_connections ENABLE ROW LEVEL SECURITY;
-- No client policy at all: tokens are only reachable through server routes.
