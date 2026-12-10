-- Retención · flujo de normas (A mano y Desde tareas → Filtro → Normas y Referencias).
-- Idempotente: el CRM también las crea solo al arrancar (lib/retencion/vigilancia/normas-store.ts).

CREATE TABLE IF NOT EXISTS retencion_norma_fuentes (
  id          BIGSERIAL PRIMARY KEY,
  proyecto_id UUID NOT NULL,
  tipo        TEXT NOT NULL,              -- 'manual' | 'tarea'
  ref         TEXT,                       -- id de la tarea (si viene de tareas)
  titulo      TEXT NOT NULL DEFAULT '',
  texto       TEXT NOT NULL DEFAULT '',
  incluida    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS retencion_norma_fuentes_ref ON retencion_norma_fuentes (proyecto_id, tipo, ref) WHERE ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS retencion_norma_fuentes_proyecto ON retencion_norma_fuentes (proyecto_id, created_at);

CREATE TABLE IF NOT EXISTS retencion_norma_unif (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  status       TEXT NOT NULL DEFAULT 'running',
  progress     JSONB,                     -- fase, coste en directo y pasos (filtro, extraer, unir, enriquecer)
  items        JSONB NOT NULL DEFAULT '[]'::jsonb,
  stats        JSONB,
  usage        JSONB,
  error        TEXT,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  heartbeat_at TIMESTAMPTZ,
  finished_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS retencion_norma_unif_proyecto ON retencion_norma_unif (proyecto_id, started_at DESC);
-- fuentes = solo lo nuevo · todas = además vuelve a revisar las normas activas
ALTER TABLE retencion_norma_unif ADD COLUMN IF NOT EXISTS modo TEXT NOT NULL DEFAULT 'fuentes';

CREATE TABLE IF NOT EXISTS retencion_norma_refs (
  id          BIGSERIAL PRIMARY KEY,
  proyecto_id UUID NOT NULL,
  texto       TEXT NOT NULL,
  fuentes     JSONB NOT NULL DEFAULT '[]'::jsonb,
  unif_id     BIGINT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS retencion_norma_refs_proyecto ON retencion_norma_refs (proyecto_id, created_at);

-- Pruebas de una norma con conversaciones reales antes de aprobarla.
CREATE TABLE IF NOT EXISTS retencion_norma_pruebas (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  regla        TEXT NOT NULL,
  code         TEXT,
  status       TEXT NOT NULL DEFAULT 'running',
  progress     JSONB,
  result       JSONB,
  usage        JSONB,
  error        TEXT,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS retencion_norma_pruebas_proyecto ON retencion_norma_pruebas (proyecto_id, started_at DESC);

-- «Vaciar todas las normas»: cómo estaba todo antes de vaciar, para poder deshacerlo.
CREATE TABLE IF NOT EXISTS retencion_norma_vaciados (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  datos        JSONB NOT NULL,
  autor        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deshecho_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS retencion_norma_vaciados_proyecto ON retencion_norma_vaciados (proyecto_id, created_at DESC);
