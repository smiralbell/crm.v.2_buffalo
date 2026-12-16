-- Páginas HTML del lead: tipo «formulario» (guarda respuestas) o «pagina» (solo para ver).
-- Idempotente. Las filas que ya existían eran formularios y se quedan así.
-- La API /api/leads/[id]/paginas-html lo aplica sola si falta.

ALTER TABLE onboarding_public_forms
  ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'formulario';

COMMENT ON COLUMN onboarding_public_forms.tipo IS
  'formulario = lleva el script que guarda respuestas; pagina = solo para ver';
