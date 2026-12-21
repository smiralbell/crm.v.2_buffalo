-- MCP único de clientes (Retención → botón «MCP único»).
-- Una sola fila: el enlace secreto (/api/mcp/clientes/<token>) cifrado y su huella SHA-256,
-- con el último uso. La crea sola lib/retencion/mcp/unificado-store.ts; este SQL es idempotente.
CREATE TABLE IF NOT EXISTS retencion_mcp_unificado (
  id                 INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  token_enc          TEXT NOT NULL,
  token_hash         TEXT NOT NULL,
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por         TEXT,
  ultimo_uso         TIMESTAMPTZ,
  ultima_herramienta TEXT,
  usos               INT NOT NULL DEFAULT 0
);
