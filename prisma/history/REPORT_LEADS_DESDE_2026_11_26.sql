-- Informe de leads desde el jueves 26-11-2026. SOLO LECTURA.
-- Lo ejecuta automáticamente scripts/leads-report-once.mjs al desplegar (una sola vez)
-- y lo manda por correo al canal de respaldo.

SELECT canal_entrada, creado, origen, nombre, empresa, email, telefono, estado
FROM (
  SELECT
    l.created_at AS ts,
    'Lead CRM' AS canal_entrada,
    to_char(l.created_at AT TIME ZONE 'Europe/Madrid', 'DD-MM-YYYY HH24:MI') AS creado,
    COALESCE(l.origen_principal, '—') AS origen,
    COALESCE(co.nombre, '—') AS nombre,
    COALESCE(co.empresa, '—') AS empresa,
    COALESCE(co.email, '—') AS email,
    COALESCE(co.telefono, '—') AS telefono,
    COALESCE(l.estado, '—') AS estado
  FROM leads l
  JOIN contacts co ON co.id = l.contact_id
  WHERE l.created_at >= TIMESTAMPTZ '2026-11-26 00:00:00+01'

  UNION ALL

  SELECT
    w.created_at AS ts,
    'Formulario web' AS canal_entrada,
    to_char(w.created_at AT TIME ZONE 'Europe/Madrid', 'DD-MM-YYYY HH24:MI') AS creado,
    COALESCE(w.payload->>'site', w.payload->>'source', '—') AS origen,
    COALESCE(w.payload->>'nombre', w.payload->>'fullname', w.payload->>'name', '—') AS nombre,
    COALESCE(w.payload->>'empresa', w.payload->>'company', '—') AS empresa,
    COALESCE(w.payload->>'email', '—') AS email,
    COALESCE(w.payload->>'telefono', w.payload->>'phone', '—') AS telefono,
    w.estado AS estado
  FROM web_form_submissions w
  WHERE w.created_at >= TIMESTAMPTZ '2026-11-26 00:00:00+01'
) t
ORDER BY ts DESC;
