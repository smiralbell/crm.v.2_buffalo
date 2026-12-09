-- Vigilancia de los clientes: a quién llega el parte de la mañana.
-- Idempotente: también se ejecuta solo desde lib/retencion/vigilancia/store.ts.
-- wa_socios: el parte de este cliente va en el mensaje de los socios (por defecto, sí, como hasta ahora).
-- wa_numeros: otros móviles (solo cifras, con prefijo de país) que reciben la línea de este cliente.

ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_socios BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_numeros JSONB NOT NULL DEFAULT '[]'::jsonb;

-- wa_manual: al terminar una revisión a mano o una prueba, el resultado también sale por WhatsApp a estos destinos.
ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_manual BOOLEAN NOT NULL DEFAULT TRUE;
-- nodos: lo que dio cada nodo del flujo en cada ejecución (recuento por fuente, normas usadas, WhatsApp enviado) para verlo en el Historial.
ALTER TABLE retencion_vig_runs ADD COLUMN IF NOT EXISTS nodos JSONB;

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
