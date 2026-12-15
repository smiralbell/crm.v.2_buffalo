-- Tipos de consulta de cada cliente (Vigilancia → Tipos de consulta).
-- Idempotente: también se crea solo al abrir la pantalla (lib/retencion/vigilancia/tipos-store.ts).

ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS tipo JSONB;

CREATE TABLE IF NOT EXISTS retencion_vig_tipos (
  id             BIGSERIAL PRIMARY KEY,
  proyecto_id    UUID NOT NULL,
  nombre         TEXT NOT NULL,
  descripcion    TEXT NOT NULL DEFAULT '',
  instruccion    TEXT NOT NULL DEFAULT '',
  instruccion_ok BOOLEAN NOT NULL DEFAULT FALSE,
  alias          JSONB NOT NULL DEFAULT '[]'::jsonb,
  estado         TEXT NOT NULL DEFAULT 'activo',
  fusionado_en   BIGINT,
  origen         TEXT NOT NULL DEFAULT 'ia',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS retencion_vig_tipos_proyecto ON retencion_vig_tipos (proyecto_id);

CREATE TABLE IF NOT EXISTS retencion_vig_tipo_manual (
  proyecto_id UUID NOT NULL,
  fuente      TEXT NOT NULL,
  conv_id     TEXT NOT NULL,
  tipo_id     BIGINT NOT NULL,
  autor       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (proyecto_id, fuente, conv_id)
);

CREATE TABLE IF NOT EXISTS retencion_vig_mensual (
  proyecto_id UUID NOT NULL,
  mes         TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'running',
  output      JSONB,
  usage       JSONB,
  error       TEXT,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  PRIMARY KEY (proyecto_id, mes)
);
