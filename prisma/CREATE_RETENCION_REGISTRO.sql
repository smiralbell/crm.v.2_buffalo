-- Registro detallado de Retención (filtro de normas, cambios del repositorio, vigilancia y examen del cerebro).
-- La app la crea sola la primera vez; este archivo es la referencia. El rastreo del cerebro usa retencion_qa_spider_log.
CREATE TABLE IF NOT EXISTS retencion_registro (
  id           BIGSERIAL PRIMARY KEY,
  proyecto_id  UUID NOT NULL,
  ambito       TEXT NOT NULL,          -- normas | cambios | vigilancia | examen
  ejecucion    TEXT NOT NULL,          -- id de la pasada o de la revisión
  at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nivel        TEXT NOT NULL DEFAULT 'info',
  texto        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS retencion_registro_ejecucion ON retencion_registro (proyecto_id, ambito, ejecucion, id);
