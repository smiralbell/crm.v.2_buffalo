-- Vigilancia de los clientes: a quién llega el parte de la mañana.
-- Idempotente: también se ejecuta solo desde lib/retencion/vigilancia/store.ts.
-- wa_socios: el parte de este cliente va en el mensaje de los socios (por defecto, sí, como hasta ahora).
-- wa_numeros: otros móviles (solo cifras, con prefijo de país) que reciben la línea de este cliente.

ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_socios BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_numeros JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Detalle de cada conversación revisada: norma por norma, quién es la persona y cuánta actividad hubo.
ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS hallazgos JSONB;
ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS contacto JSONB;
ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS actividad JSONB;

-- Cuándo se manda el parte: una sola programación para todos los clientes (una fila, JSON).
CREATE TABLE IF NOT EXISTS retencion_vig_programa (
  id INT PRIMARY KEY DEFAULT 1,
  datos JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
