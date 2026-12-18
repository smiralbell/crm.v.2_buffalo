-- La web de cada cliente en Retención, cuando se pone a mano.
-- Sin fila, el CRM usa el dominio del correo de empresa del contacto. Se crea sola la primera vez.
CREATE TABLE IF NOT EXISTS retencion_marca (
  proyecto_id UUID PRIMARY KEY,
  dominio     TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
