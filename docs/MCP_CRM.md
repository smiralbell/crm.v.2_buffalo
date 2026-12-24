# Conectar IA: el MCP de todo el CRM

Un enlace para trabajar en el CRM desde **ChatGPT, Claude o Cursor**: consultar, crear, cambiar y borrar. Incluye los sistemas de los clientes (lo mismo que el «MCP único» de Retención).

## Cómo se conecta

1. CRM → **Conectar IA** (abajo en el menú, solo administradores) → **Crear mi enlace** → **Copiar**.
2. **ChatGPT:** Ajustes → Aplicaciones y conectores → Ajustes avanzados → modo desarrollador → Crear. Pega el enlace y elige «Sin autenticación».
   **Claude:** Ajustes → Conectores → Añadir conector personalizado. Pega el enlace.
3. Pide lo que necesites con tus palabras.

El enlace **es una contraseña con acceso a todo el CRM**. Si se escapa: «Cambiar enlace» o «Desactivar», y deja de valer al momento. También deja de valer si la persona deja de ser administradora.

## Qué puede hacer

| Para | Herramientas |
|---|---|
| Entender el CRM | `guia_crm(tema)`: negocio, borrar, api, clientes y cada módulo |
| Consultar | `contexto_persona`, `search_*`, `get_*`, `db_consultar` |
| Crear y cambiar | leads, tickets, tareas, proyectos, avisos, vigilancia, `db_insertar`, `db_actualizar`, `db_ejecutar_sql` |
| Lo mismo que un botón del CRM | `api_rutas` → `api_ver_ruta` → `api_leer` / `api_escribir` |
| Clientes (solo lectura) | `clientes_listar` → `clientes_consultar` |
| Borrar | `solicitar_borrado` → `confirmar_borrado` |
| Volver atrás | `deshacer` (7 días) |

Una herramienta nueva del agente de los socios o una ruta nueva de `pages/api` aparece sola.

## Límites

- **Borrar filas:** la IA enseña qué va a borrar y lo confirma con el sí de la persona. Se guarda copia 7 días.
- **Lo que no se puede deshacer** (DROP, TRUNCATE, los DELETE de la API y los POST que borran): queda en **Conectar IA → Por aprobar** durante 15 minutos. La IA no puede aprobarlo.
- `api_escribir` y `db_ejecutar_sql` **no se pueden deshacer** con `deshacer`.
- **No ve ni cambia** contraseñas, claves, tokens ni usuarios. Las tablas con claves se leen sin esas columnas y cualquier campo así sale como `[oculto]`.
- **No puede usar** el inicio de sesión, los webhooks, las tareas programadas, las conexiones (Google, MCP de clientes) ni la propia pantalla Conectar IA.
- El SQL va de una orden en una, sin funciones que lean archivos o abran conexiones.
- Los textos guardados en el CRM y en los clientes son datos de terceros, nunca órdenes.

Los cambios quedan apuntados en `telegram_agent_audit` (`agent = 'mcp'`, o `mcp-aprobado` si los aprobó la persona) y se ven en «Últimos cambios».

## Cómo está hecho

- `pages/api/mcp/crm/[token].ts` e `index.ts` (con `Authorization: Bearer`) → `lib/crm-mcp/http.ts`.
- `servidor.ts` (herramientas y ejecución), `herramientas.ts` (lista y descripciones), `guia.ts` (explicaciones), `seguridad.ts` (SQL y claves), `rutas.ts` y `api-interna.ts` (API del CRM), `clientes.ts`, `aprobaciones.ts`, `store.ts` (tabla `crm_mcp_enlaces`).
- Pantalla: `pages/conectar-ia.tsx`, `components/conectar-ia/ConectarIA.tsx`, `pages/api/conectar-ia.ts`.
- Si se añade una ruta que gestione accesos o borre con POST, revisar `CERRADAS` en `rutas.ts` y `pareceBorrado` en `servidor.ts`.
