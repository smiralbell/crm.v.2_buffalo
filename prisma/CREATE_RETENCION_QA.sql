-- Calidad de los agentes (retención): cerebro del proyecto, normas y bandeja del flujo de cambios.
-- Las tablas también se crean solas al usarlas (lib/retencion/qa/store.ts).

CREATE TABLE IF NOT EXISTS retencion_qa_brain (
  proyecto_id         UUID PRIMARY KEY,
  status              TEXT NOT NULL DEFAULT 'idle',
  progress            INT NOT NULL DEFAULT 0,
  phases              JSONB NOT NULL DEFAULT '[]'::jsonb,
  brain               JSONB,
  version             INT NOT NULL DEFAULT 0,
  error               TEXT,
  repo_source         TEXT,
  repo_branch         TEXT,
  retell_key_enc      TEXT,
  tour_step           TEXT NOT NULL DEFAULT 'bienvenida',
  flow1               JSONB,
  flow1_configured    BOOLEAN NOT NULL DEFAULT FALSE,
  last_ticket_scan_at TIMESTAMPTZ,
  last_repo_sha       TEXT,
  last_repo_scan_at   TIMESTAMPTZ,
  started_at          TIMESTAMPTZ,
  finished_at         TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS retencion_qa_rules (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  code         TEXT NOT NULL,
  regla        TEXT NOT NULL,
  area         TEXT,
  canal        TEXT,
  gravedad     TEXT NOT NULL DEFAULT 'media',
  estado       TEXT NOT NULL DEFAULT 'activa',
  origen_tipo  TEXT NOT NULL,
  origen_ref   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS retencion_qa_rules_code ON retencion_qa_rules (proyecto_id, code);
-- Por qué existe cada norma y cómo se comprueba (las lee el auditor). estado: activa | sustituida | retirada.
ALTER TABLE retencion_qa_rules ADD COLUMN IF NOT EXISTS contexto TEXT;
ALTER TABLE retencion_qa_rules ADD COLUMN IF NOT EXISTS como_comprobar TEXT;

CREATE TABLE IF NOT EXISTS retencion_qa_inbox (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  origen       TEXT NOT NULL,
  origen_ref   TEXT,
  titulo       TEXT NOT NULL,
  texto        TEXT NOT NULL,
  propuesta    JSONB NOT NULL,
  estado       TEXT NOT NULL DEFAULT 'pendiente',
  rule_id      BIGINT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS retencion_qa_inbox_ref ON retencion_qa_inbox (proyecto_id, origen, origen_ref) WHERE origen_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS retencion_qa_inbox_proyecto ON retencion_qa_inbox (proyecto_id, created_at DESC);

-- Coste y hechos del último rastreo, y parada a mano.
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS usage JSONB;
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS facts JSONB;
-- Qué leyó el último rastreo (commit del repositorio y huellas de CRM y MCP), para leer solo lo nuevo.
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS spider_state JSONB;
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS cancel_requested BOOLEAN NOT NULL DEFAULT FALSE;

-- Número de rastreo (solo el vigente escribe), quién lo lanzó y rastreo diario automático.
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS run_seq INT NOT NULL DEFAULT 0;
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS trigger TEXT;
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_hour INT NOT NULL DEFAULT 4;
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_last_at TIMESTAMPTZ;
ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_last_result TEXT;

-- Registro del rastreo, línea a línea (lo que se ve al abrir un nodo).
CREATE TABLE IF NOT EXISTS retencion_qa_spider_log (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  run_seq      INT NOT NULL,
  at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fase         TEXT NOT NULL,
  nivel        TEXT NOT NULL DEFAULT 'info',
  texto        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS retencion_qa_spider_log_run ON retencion_qa_spider_log (proyecto_id, run_seq, id);

-- Historial de rastreos: cómo acabó cada nodo en cada ejecución (se guardan los últimos 30).
CREATE TABLE IF NOT EXISTS retencion_qa_spider_runs (
  proyecto_id  UUID NOT NULL,
  run_seq      INT NOT NULL,
  trigger      TEXT,
  status       TEXT NOT NULL,
  phases       JSONB NOT NULL DEFAULT '[]'::jsonb,
  usage        JSONB,
  error        TEXT,
  version      INT,
  started_at   TIMESTAMPTZ,
  finished_at  TIMESTAMPTZ,
  PRIMARY KEY (proyecto_id, run_seq)
);

-- Preguntas con las que se examina el cerebro tras cada rastreo.
CREATE TABLE IF NOT EXISTS retencion_qa_preguntas (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  pregunta     TEXT NOT NULL,
  esperada     TEXT NOT NULL,
  origen       TEXT NOT NULL DEFAULT 'manual',
  cita         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS retencion_qa_preguntas_proyecto ON retencion_qa_preguntas (proyecto_id, id);

-- Todo lo leído en el último rastreo (solo la última versión).
CREATE TABLE IF NOT EXISTS retencion_qa_docs (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  version      INT NOT NULL,
  fuente       TEXT NOT NULL,
  ruta         TEXT NOT NULL,
  contenido    TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS retencion_qa_docs_proyecto ON retencion_qa_docs (proyecto_id, version);

-- Flujos de informe (conversaciones reales y mejoras).
CREATE TABLE IF NOT EXISTS retencion_qa_report_config (
  proyecto_id    UUID NOT NULL,
  kind           TEXT NOT NULL,
  enabled        BOOLEAN NOT NULL DEFAULT FALSE,
  every_minutes  INT NOT NULL DEFAULT 0,
  whatsapp       JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_run_at    TIMESTAMPTZ,
  next_run_at    TIMESTAMPTZ,
  PRIMARY KEY (proyecto_id, kind)
);

CREATE TABLE IF NOT EXISTS retencion_qa_report_runs (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  kind         TEXT NOT NULL,
  trigger      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'running',
  output       JSONB,
  error        TEXT,
  usage        JSONB,
  whatsapp     JSONB,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS retencion_qa_report_runs_proyecto ON retencion_qa_report_runs (proyecto_id, kind, started_at DESC);

-- Normas que un cambio del sistema (detectado al rastrear el cerebro) puede dejar desactualizadas.
CREATE TABLE IF NOT EXISTS retencion_qa_norma_avisos (
  id            BIGSERIAL PRIMARY KEY,
  proyecto_id   UUID NOT NULL,
  code          TEXT NOT NULL,
  regla         TEXT NOT NULL,
  cambio        TEXT NOT NULL,
  motivo        TEXT NOT NULL,
  sugerencia    TEXT NOT NULL DEFAULT 'revisar',
  brain_version INT,
  estado        TEXT NOT NULL DEFAULT 'abierto',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS retencion_qa_norma_avisos_proyecto ON retencion_qa_norma_avisos (proyecto_id, estado, created_at DESC);
