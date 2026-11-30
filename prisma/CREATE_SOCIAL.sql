-- Redes sociales (lib/marketing/social.ts): Zernio, Metricool y resultados a mano.
-- Solo crea tablas nuevas; no toca nada existente. Idempotente: el CRM también las crea solo.
CREATE TABLE IF NOT EXISTS social_posts (
  network            TEXT NOT NULL,
  external_id        TEXT NOT NULL,
  source             TEXT NOT NULL,
  account            TEXT,
  url                TEXT,
  published_at       TIMESTAMPTZ NOT NULL,
  formato            TEXT NOT NULL,
  texto              TEXT,
  miniatura          TEXT,
  duracion_s         NUMERIC,
  vistas             INTEGER NOT NULL DEFAULT 0,
  alcance            INTEGER,
  me_gusta           INTEGER NOT NULL DEFAULT 0,
  comentarios        INTEGER NOT NULL DEFAULT 0,
  compartidos        INTEGER NOT NULL DEFAULT 0,
  guardados          INTEGER,
  tiempo_medio_s     NUMERIC,
  retencion_pct      NUMERIC,
  salto_pct          NUMERIC,
  seguidores_nuevos  INTEGER,
  visitas_perfil     INTEGER,
  clics              INTEGER,
  plan_item_id       INTEGER,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (network, external_id)
);
CREATE INDEX IF NOT EXISTS idx_social_posts_published ON social_posts (published_at);
CREATE TABLE IF NOT EXISTS social_accounts_daily (
  fecha              DATE NOT NULL,
  network            TEXT NOT NULL,
  account            TEXT NOT NULL,
  seguidores         INTEGER,
  seguidores_nuevos  INTEGER,
  alcance            INTEGER,
  visitas_perfil     INTEGER,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (fecha, network, account)
);
CREATE TABLE IF NOT EXISTS social_sync (
  source     TEXT PRIMARY KEY,
  last_sync  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
