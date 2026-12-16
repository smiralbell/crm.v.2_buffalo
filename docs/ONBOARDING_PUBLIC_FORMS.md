# Páginas HTML del lead (enlace público)

En la ficha de cada lead (`/leads/[id]`) está la tarjeta **«Páginas HTML»**:

1. **Nueva** → eliges qué es:
   - **Formulario**: el cliente lo rellena y las respuestas se guardan en el lead (como los formularios de onboarding de antes). Lleva el script `window.BuffaloCRM.submit`.
   - **Otra página**: propuesta, presentación o landing. Solo para ver: se sirve sin script y `POST /api/f/[slug]` la rechaza.

   Luego título interno, nombre del enlace (p. ej. `delokos-propuesta`) y el HTML (pegado o con **Subir .html**). Columna `tipo` en `onboarding_public_forms` (`prisma/ALTER_ONBOARDING_PUBLIC_FORMS_TIPO.sql`; las filas antiguas quedan como formulario).
2. Al crearla, el enlace se copia solo: `https://forms.TU-DOMINIO/f/delokos-propuesta`.
3. **Editar** cambia el HTML sin cambiar el enlace. **Pausar** hace que deje de abrir. **Borrar** elimina la página y sus respuestas (no se puede deshacer).
4. Si la página tiene formulario, cada respuesta se guarda y aparece en el **Historial** del lead con un resumen. El detalle está en **Respuestas**.

Crear, pausar, activar y borrar también quedan anotados en el Historial. Una respuesta **no mueve** la tarjeta del pipeline (antes la pasaba a «En desarrollo», porque solo se usaba en Onboarding).

Antes estaba en la ficha de Onboarding (`/onboarding/proyectos/[id]`), que se quitó el 24-11-2026. Las páginas y respuestas antiguas siguen en las mismas tablas y aparecen en la ficha de su lead.

## Dominio público (sin CRM / sin login)

Los links compartidos **no deben usar** el host del CRM
(`n8n-crmv2-buffalo…` o `crm.agenciabuffalo.es`), porque el cliente podría abrir `/login`.

### 1. Crea un subdominio solo para formularios

Ejemplo: `forms.agenciabuffalo.es` → apunta (CNAME/A) al **mismo** servicio EasyPanel del CRM.

### 2. Variables de entorno (EasyPanel)

```env
FORMS_PUBLIC_HOST=forms.agenciabuffalo.es
```

Basta con esa variable: se lee en **runtime**, así que cambiar el dominio solo
requiere reiniciar el servicio (no reconstruir la imagen). La tarjeta de la ficha del lead
recibe el dominio desde la API, no del bundle.

`NEXT_PUBLIC_FORMS_BASE_URL` sigue soportada pero es opcional: Next la incrusta
durante `npm run build`, que en este repo ocurre dentro del Dockerfile, por lo que
solo surte efecto si reconstruyes la imagen.

Con eso:
- Al copiar el link sale `https://forms.agenciabuffalo.es/f/delockos`
- En ese host, `/login` y el resto del CRM están **bloqueados** (middleware)
- Solo funcionan `/f/*` y `/api/f/*`

### 3. SQL en producción

Ejecuta `prisma/CREATE_ONBOARDING_PUBLIC_FORMS.sql` en la BD de producción si aún no está.


El cliente **no entra al CRM**: la página `/f/[slug]` no tiene sidebar, login ni sesión.
El HTML se sirve como **documento completo** (`Content-Type: text/html`), así que funcionan
`<!doctype html>`, `<head>`, CSS externos, fuentes y `<script>` (formularios SPA tipo Delokos).

## Tablas Postgres

- `onboarding_public_forms` — HTML + slug por lead
- `onboarding_form_submissions` — cada respuesta (`payload` JSONB)

Migración: `prisma/CREATE_ONBOARDING_PUBLIC_FORMS.sql` (la API también crea las tablas si faltan).

## Cómo preparar el HTML

Puedes pegar:
- Un fragmento (`<form>…</form>`) — el CRM lo envuelve en un documento básico.
- Un HTML completo (`<!doctype html>…`) — se sirve tal cual, con CSS y JS incluidos.

### Envío al CRM (obligatorio)

El CRM inyecta en la página pública:

```js
window.BuffaloCRM.submit({ campo: "valor", ... })
```

Eso es lo que guarda la respuesta en Postgres. Si el HTML solo muestra un modal de “¡Enviado!” sin llamar a eso (ni usar un `<form>` nativo), **no habrá filas en Respuestas**.

#### Cuestionarios SPA (recomendado)

```js
function enviarAlCRM() {
  if (!window.BuffaloCRM) {
    alert("Abre el link /f/… del CRM, no el HTML suelto.");
    return;
  }
  BuffaloCRM.submit({
    empresa: "Nombre cliente",
    formulario: "Diagnóstico equipo",
    contacto_nombre: answers.nombre || "",
    ...answers,
  }).then(function (ok) {
    if (ok) {
      /* modal de gracias */
    } else {
      alert("No se pudieron guardar las respuestas.");
    }
  });
}
```

En el botón final: `data-act="submit"` → `enviarAlCRM()` (no solo localStorage / email).

#### Formulario HTML clásico

```html
<form>
  <label>Nombre <input name="contacto_nombre" required /></label>
  <label>Email <input type="email" name="contacto_email" required /></label>
  <label>Empresa <input name="empresa" /></label>
  <button type="submit">Enviar</button>
</form>
```

Campos con **`name`**. Sin `action`/`method`: el CRM captura el submit.

### Nombres recomendados

| `name` | Uso |
|--------|-----|
| `contacto_nombre` | Nombre |
| `contacto_email` | Email |
| `contacto_tel` / `telefono` | Teléfono |
| `empresa` / `contacto_empresa` | Empresa |
| `notas` / `mensaje` | Texto libre |

Puedes usar **cualquier** clave: todo va al JSON `payload`.

## APIs

| Ruta | Auth | Uso |
|------|------|-----|
| `GET/POST/PATCH/DELETE /api/leads/[id]/paginas-html` | CRM (admin y project manager) | Listar, crear, editar, pausar y borrar |
| `GET /api/f/[slug]` | Público | Devuelve HTML activo |
| `POST /api/f/[slug]` | Público | Guarda envío |

## Seguridad

- Rutas públicas sin `requireAuth` y sin `Layout`.
- El slug solo resuelve ese formulario; no lista leads ni datos del CRM.
- Pausar el formulario (`is_active = false`) deja el link inaccesible.
