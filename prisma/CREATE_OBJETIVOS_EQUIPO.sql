-- Objetivos del equipo (Dashboard). Tablas nuevas, idempotente.
-- El CRM también las crea la primera vez que se abren (lib/objetivos/store.ts).
-- Nada se borra de verdad: «borrar» es poner deleted_at.
CREATE TABLE IF NOT EXISTS objetivos_equipo (
  id            SERIAL PRIMARY KEY,
  titulo        TEXT NOT NULL,
  fecha_limite  DATE NOT NULL,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS objetivos_equipo_tareas (
  id           SERIAL PRIMARY KEY,
  objetivo_id  INTEGER NOT NULL REFERENCES objetivos_equipo (id),
  titulo       TEXT NOT NULL,
  persona_id   INTEGER,
  persona      TEXT,
  hecha        BOOLEAN NOT NULL DEFAULT FALSE,
  hecha_at     TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_objetivos_equipo_tareas_objetivo ON objetivos_equipo_tareas (objetivo_id);
