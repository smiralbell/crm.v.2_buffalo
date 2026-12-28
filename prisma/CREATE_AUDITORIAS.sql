-- Auditorías con clientes (Leads → Auditorías). Se crean solas al usarlas (lib/auditoria/schema.ts).
-- Es seguro ejecutarlo varias veces.

CREATE TABLE IF NOT EXISTS auditoria_reuniones (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id              INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  titulo               TEXT NOT NULL,
  modalidad            TEXT NOT NULL DEFAULT 'sin_definir',
  modalidad_manual     BOOLEAN NOT NULL DEFAULT FALSE,
  inicio               TIMESTAMPTZ NOT NULL,
  fin                  TIMESTAMPTZ,
  enlace               TEXT,
  lugar                TEXT,
  estado               TEXT NOT NULL DEFAULT 'programada',
  quitada              BOOLEAN NOT NULL DEFAULT FALSE,
  primera              BOOLEAN NOT NULL DEFAULT FALSE,
  origen               TEXT NOT NULL DEFAULT 'manual',
  refs                 TEXT[] NOT NULL DEFAULT '{}',
  preauditoria_estado  TEXT NOT NULL DEFAULT 'no',
  preauditoria         JSONB,
  preauditoria_error   TEXT,
  preauditoria_at      TIMESTAMPTZ,
  preauditoria_intentos INTEGER NOT NULL DEFAULT 0,
  preauditoria_desde   TIMESTAMPTZ,
  linkedin_texto       TEXT,
  avisada_at           TIMESTAMPTZ,
  avisada_para         TIMESTAMPTZ,
  creada_por           TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auditoria_reuniones_lead ON auditoria_reuniones (lead_id, inicio DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_reuniones_inicio ON auditoria_reuniones (inicio);
CREATE INDEX IF NOT EXISTS idx_auditoria_reuniones_refs ON auditoria_reuniones USING GIN (refs);
