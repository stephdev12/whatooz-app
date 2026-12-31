-- ============================================================
-- Migration 025: Organization invitations (email + secure token)
-- Only a SHA-256 hash of the token is stored; the clear token lives
-- only in the invitation link sent by email.
-- ============================================================
CREATE TABLE IF NOT EXISTS organization_invitations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'AGENT', 'VIEWER')),
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  message TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  send_count INT NOT NULL DEFAULT 1,
  accepted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One pending invitation per email and organization
CREATE UNIQUE INDEX IF NOT EXISTS uq_org_invitations_pending
  ON organization_invitations(organization_id, lower(email)) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_org_invitations_org ON organization_invitations(organization_id, status);

ALTER TABLE organization_invitations ENABLE ROW LEVEL SECURITY;
-- Admins can see their org invitations; all writes go through the API (service role)
DROP POLICY IF EXISTS "org_invitations_select_admin" ON organization_invitations;
CREATE POLICY "org_invitations_select_admin" ON organization_invitations
  FOR SELECT USING (has_org_role(organization_id, 'ADMIN'));
