-- Forms with live data: one key pair per workspace (Meta keeps the public half on each number),
-- and the workspace's own server, which gives the data.

CREATE TABLE IF NOT EXISTS flow_keys (
  organization_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  public_key_pem text NOT NULL,
  private_key_encrypted text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE flow_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flow_keys FROM anon, authenticated;

ALTER TABLE flow_endpoint_configs
  ADD COLUMN IF NOT EXISTS target_url text,
  ADD COLUMN IF NOT EXISTS signing_secret_encrypted text;
