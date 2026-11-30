-- Email outreach con datos de Warmbly (lib/marketing/email-outreach.ts).
-- Solo crea tablas nuevas; no toca nada existente. Idempotente: el CRM también las crea solo.
CREATE TABLE IF NOT EXISTS email_outreach_daily (
  fecha             DATE NOT NULL,
  campaign_id       TEXT NOT NULL,
  campaign_name     TEXT NOT NULL,
  nicho             TEXT,
  enviados          INTEGER NOT NULL DEFAULT 0,
  contactos_nuevos  INTEGER NOT NULL DEFAULT 0,
  respuestas        INTEGER NOT NULL DEFAULT 0,
  positivas         INTEGER NOT NULL DEFAULT 0,
  ahora_no          INTEGER NOT NULL DEFAULT 0,
  negativas         INTEGER NOT NULL DEFAULT 0,
  fuera_oficina     INTEGER NOT NULL DEFAULT 0,
  bajas             INTEGER NOT NULL DEFAULT 0,
  rebotes           INTEGER NOT NULL DEFAULT 0,
  quejas            INTEGER NOT NULL DEFAULT 0,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (fecha, campaign_id)
);
CREATE TABLE IF NOT EXISTS email_outreach_steps (
  campaign_id  TEXT NOT NULL,
  paso         INTEGER NOT NULL,
  variante     TEXT NOT NULL DEFAULT 'A',
  asunto       TEXT,
  enviados     INTEGER NOT NULL DEFAULT 0,
  respuestas   INTEGER NOT NULL DEFAULT 0,
  positivas    INTEGER NOT NULL DEFAULT 0,
  rebotes      INTEGER NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (campaign_id, paso, variante)
);
CREATE TABLE IF NOT EXISTS email_outreach_mailboxes (
  email              TEXT PRIMARY KEY,
  estado             TEXT NOT NULL DEFAULT 'sano',
  enviados_hoy       INTEGER NOT NULL DEFAULT 0,
  limite_dia         INTEGER NOT NULL DEFAULT 0,
  warmup_reply_rate  NUMERIC,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS email_outreach_contacts (
  email        TEXT PRIMARY KEY,
  campaign_id  TEXT NOT NULL,
  nicho        TEXT,
  personal     BOOLEAN,
  added_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_outreach_contacts_added ON email_outreach_contacts (added_at);
CREATE TABLE IF NOT EXISTS email_outreach_replies (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL,
  campaign_id    TEXT NOT NULL,
  tipo           TEXT NOT NULL,
  recibida_at    TIMESTAMPTZ NOT NULL,
  contestada_at  TIMESTAMPTZ,
  nombre         TEXT,
  empresa        TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_outreach_replies_recibida ON email_outreach_replies (recibida_at);
CREATE TABLE IF NOT EXISTS email_outreach_sync (
  id         INTEGER PRIMARY KEY DEFAULT 1,
  last_sync  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS email_outreach_goals (
  period              TEXT PRIMARY KEY,
  reuniones_objetivo  INTEGER,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
