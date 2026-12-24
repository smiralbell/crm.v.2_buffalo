-- MCP del CRM completo (Conectar IA): un enlace secreto por administrador, cifrado y con su huella SHA-256.
-- La crea sola lib/crm-mcp/store.ts; este SQL es idempotente.
CREATE TABLE IF NOT EXISTS crm_mcp_enlaces (
  user_id            INT PRIMARY KEY,
  token_enc          TEXT NOT NULL,
  token_hash         TEXT NOT NULL UNIQUE,
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ultimo_uso         TIMESTAMPTZ,
  ultima_herramienta TEXT,
  usos               INT NOT NULL DEFAULT 0
);
