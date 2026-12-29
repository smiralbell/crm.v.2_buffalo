import { getPool } from '@/lib/db'

/** Tablas de las auditorías con clientes (el mismo SQL está en prisma/CREATE_AUDITORIAS.sql). */

const SQL = `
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
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS empezada_at TIMESTAMPTZ;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS terminada_at TIMESTAMPTZ;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS ultimo_segmento_at TIMESTAMPTZ;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS fireflies_id TEXT;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS ficha JSONB;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS ficha_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS ficha_rev BIGINT NOT NULL DEFAULT 0;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS analisis_desde TIMESTAMPTZ;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS analisis_at TIMESTAMPTZ;
ALTER TABLE auditoria_reuniones ADD COLUMN IF NOT EXISTS analisis_error TEXT;

CREATE SEQUENCE IF NOT EXISTS auditoria_rev_seq;

CREATE TABLE IF NOT EXISTS auditoria_grabaciones (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reunion_id            UUID NOT NULL REFERENCES auditoria_reuniones(id) ON DELETE CASCADE,
  orden                 INTEGER NOT NULL,
  estado                TEXT NOT NULL DEFAULT 'grabando',
  fuente                TEXT NOT NULL DEFAULT 'micro',
  mime                  TEXT NOT NULL,
  iniciada_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  terminada_at          TIMESTAMPTZ,
  ultimo_trozo_at       TIMESTAMPTZ,
  duracion_ms           INTEGER NOT NULL DEFAULT 0,
  bytes                 BIGINT NOT NULL DEFAULT 0,
  huecos                BOOLEAN NOT NULL DEFAULT FALSE,
  audio_borrado         BOOLEAN NOT NULL DEFAULT FALSE,
  transcripcion_estado  TEXT NOT NULL DEFAULT 'no',
  transcripcion_error   TEXT,
  pausas                JSONB NOT NULL DEFAULT '[]'::jsonb,
  creada_por            TEXT
);
CREATE INDEX IF NOT EXISTS idx_auditoria_grabaciones ON auditoria_grabaciones (reunion_id, orden);

CREATE TABLE IF NOT EXISTS auditoria_audio (
  grabacion_id  UUID NOT NULL REFERENCES auditoria_grabaciones(id) ON DELETE CASCADE,
  seq           INTEGER NOT NULL,
  datos         BYTEA NOT NULL,
  bytes         INTEGER NOT NULL,
  PRIMARY KEY (grabacion_id, seq)
);

CREATE TABLE IF NOT EXISTS auditoria_segmentos (
  id            BIGSERIAL PRIMARY KEY,
  reunion_id    UUID NOT NULL REFERENCES auditoria_reuniones(id) ON DELETE CASCADE,
  grabacion_id  UUID REFERENCES auditoria_grabaciones(id) ON DELETE SET NULL,
  clave         TEXT NOT NULL,
  rev           BIGINT NOT NULL DEFAULT nextval('auditoria_rev_seq'),
  fuente        TEXT NOT NULL,
  hablante      TEXT NOT NULL,
  texto         TEXT NOT NULL,
  idioma        TEXT,
  en            TIMESTAMPTZ NOT NULL,
  corregido     BOOLEAN NOT NULL DEFAULT FALSE,
  sustituido    BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (reunion_id, clave)
);
CREATE INDEX IF NOT EXISTS idx_auditoria_segmentos_rev ON auditoria_segmentos (reunion_id, rev);
CREATE INDEX IF NOT EXISTS idx_auditoria_segmentos_en ON auditoria_segmentos (reunion_id, en, id);

CREATE TABLE IF NOT EXISTS auditoria_apis (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clave           TEXT NOT NULL UNIQUE,
  programa        TEXT NOT NULL,
  url             TEXT,
  pedidas         TEXT[] NOT NULL DEFAULT '{}',
  estado          TEXT NOT NULL DEFAULT 'en_marcha',
  desde           TIMESTAMPTZ,
  intentos        INTEGER NOT NULL DEFAULT 0,
  error           TEXT,
  datos           JSONB,
  anteriores      JSONB NOT NULL DEFAULT '[]'::jsonb,
  correo          JSONB,
  investigada_at  TIMESTAMPTZ,
  creada_por      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auditoria_api_usos (
  api_id      UUID NOT NULL REFERENCES auditoria_apis(id) ON DELETE CASCADE,
  reunion_id  UUID NOT NULL REFERENCES auditoria_reuniones(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (api_id, reunion_id)
);
CREATE INDEX IF NOT EXISTS idx_auditoria_api_usos_reunion ON auditoria_api_usos (reunion_id);

CREATE TABLE IF NOT EXISTS auditoria_evaluaciones (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reunion_id  UUID NOT NULL REFERENCES auditoria_reuniones(id) ON DELETE CASCADE,
  pregunta    TEXT NOT NULL DEFAULT '',
  segs        JSONB NOT NULL DEFAULT '[]'::jsonb,
  estado      TEXT NOT NULL DEFAULT 'pendiente',
  desde       TIMESTAMPTZ,
  intentos    INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  datos       JSONB,
  elegida     TEXT,
  quitada     BOOLEAN NOT NULL DEFAULT FALSE,
  creada_por  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auditoria_evaluaciones_reunion ON auditoria_evaluaciones (reunion_id, created_at DESC);

CREATE TABLE IF NOT EXISTS auditoria_cierres (
  reunion_id     UUID PRIMARY KEY REFERENCES auditoria_reuniones(id) ON DELETE CASCADE,
  estado         TEXT NOT NULL DEFAULT 'en_marcha',
  desde          TIMESTAMPTZ,
  intentos       INTEGER NOT NULL DEFAULT 0,
  error          TEXT,
  datos          JSONB,
  anterior       JSONB,
  clasificacion  TEXT,
  version        INTEGER NOT NULL DEFAULT 0,
  rev            BIGINT NOT NULL DEFAULT 0,
  generado_at    TIMESTAMPTZ,
  editado_at     TIMESTAMPTZ,
  editado_por    TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`

let listo: Promise<void> | null = null

export function ensureAuditoriaTables(): Promise<void> {
  if (!listo) {
    listo = getPool()
      .query(SQL)
      .then(() => undefined)
      .catch((e) => {
        listo = null
        throw e
      })
  }
  return listo
}
