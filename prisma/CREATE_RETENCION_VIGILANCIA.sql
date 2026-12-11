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

-- «Esto estaba bien»: lo que la dirección corrige de una revisión. El auditor aprende de ello y se puede deshacer.
ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS correccion JSONB;
CREATE TABLE IF NOT EXISTS retencion_vig_correcciones (
  id BIGSERIAL PRIMARY KEY,
  proyecto_id UUID NOT NULL,
  run_id BIGINT NOT NULL,
  fuente TEXT NOT NULL,
  conv_id TEXT NOT NULL,
  quitados JSONB NOT NULL DEFAULT '[]'::jsonb,
  explicacion TEXT NOT NULL DEFAULT '',
  autor TEXT NOT NULL DEFAULT '',
  original JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  anulada_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS retencion_vig_correcciones_proyecto ON retencion_vig_correcciones (proyecto_id, created_at DESC);

-- Prompt, sistema, lado humano y promesas de cada conversación.
ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS analisis JSONB;
-- El examen del revisor: 10 conversaciones inventadas, unas bien y otras con un fallo escondido (solo se guarda el último).
CREATE TABLE IF NOT EXISTS retencion_vig_examen (
  proyecto_id UUID PRIMARY KEY,
  resultado JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
