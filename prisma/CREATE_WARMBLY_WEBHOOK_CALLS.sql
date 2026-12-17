-- Registro de las llamadas al webhook de respuestas positivas de Warmbly (POST /api/webhooks/warmbly).
-- Una fila por llamada recibida, también las rechazadas. Tabla NUEVA: no toca nada existente.
-- resultado: ok | firma_mala | duplicado | ignorado | error
-- El CRM la crea solo al recibir la primera llamada (lib/marketing/warmbly-webhook.store.ts). Idempotente.

CREATE TABLE IF NOT EXISTS warmbly_webhook_calls (
  id            BIGSERIAL PRIMARY KEY,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_id      TEXT,
  event         TEXT,
  resultado     TEXT NOT NULL,
  http_status   INTEGER NOT NULL,
  detalle       TEXT,
  contact_email TEXT,
  intent        TEXT,
  lead_id       INTEGER,
  ip            TEXT,
  user_agent    TEXT
);
CREATE INDEX IF NOT EXISTS idx_warmbly_webhook_calls_event ON warmbly_webhook_calls (event_id);
CREATE INDEX IF NOT EXISTS idx_warmbly_webhook_calls_received ON warmbly_webhook_calls (received_at DESC);
