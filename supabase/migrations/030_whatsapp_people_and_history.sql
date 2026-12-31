-- ============================================================
-- 030 — WhatsApp people without a visible number, past messages of a number, edits
-- ============================================================

-- 1. PEOPLE ----------------------------------------------------------------------
-- WhatsApp hides the number of people who chose a username and gives this id instead.
-- contacts.phone then holds the id too, until the number is known.
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS wa_user_id TEXT;
CREATE INDEX IF NOT EXISTS idx_contacts_wa_user ON contacts(organization_id, wa_user_id) WHERE wa_user_id IS NOT NULL;

-- 2. MESSAGES --------------------------------------------------------------------
ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS reaction TEXT; -- emoji put on this message by the other side

-- 3. NUMBERS ---------------------------------------------------------------------
-- Also used in the WhatsApp Business app of a phone
ALTER TABLE whatsapp_config ADD COLUMN IF NOT EXISTS coexists BOOLEAN NOT NULL DEFAULT FALSE;
-- Past messages: requested | syncing | done | declined | failed | null (a number only used here)
ALTER TABLE whatsapp_config ADD COLUMN IF NOT EXISTS history_state TEXT;
ALTER TABLE whatsapp_config ADD COLUMN IF NOT EXISTS history_progress SMALLINT;
-- Why Meta cut the link, in its own words
ALTER TABLE whatsapp_config ADD COLUMN IF NOT EXISTS disconnect_reason TEXT;
-- Two-step code of the number, encrypted: never readable from the browser
ALTER TABLE whatsapp_config ADD COLUMN IF NOT EXISTS two_step_pin_encrypted TEXT;
GRANT SELECT (coexists, history_state, history_progress, disconnect_reason) ON whatsapp_config TO authenticated;

-- 4. EVENTS KEPT BEFORE THEY ARE READ ---------------------------------------------
CREATE INDEX IF NOT EXISTS idx_meta_webhook_events_waiting ON meta_webhook_events(received_at) WHERE status = 'received';
