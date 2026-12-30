# Retención (ENG 4) — auditoría, contexto e informe mensual

## Quién aparece en la lista

Solo los proyectos Buffalo en producción (`lib/retencion/eligibility.ts`):

- `es_buffalo = true`
- `status = 'active'`

La mensualidad no cuenta. Los developers solo ven los proyectos que tienen asignados, y sin precios.

## La portada (`/retencion`)

Una caja por proyecto (logo, empresa, web, estado y cifras) o, si se elige, una tabla. La vista elegida se recuerda en el navegador. Al pulsar se abre el proyecto.

- **Estado** (`lib/retencion/resumen.ts`, reglas fijas): «Hacer hoy» con una incidencia abierta, un ticket de prioridad `high` o `critical`, o una revisión en rojo; «Por mejorar» con otros tickets, revisión en naranja, un MCP con fallo o sin iniciar sesión, o más de 48 h sin revisar; «Todo bien» con nada abierto y la última revisión en verde; «Sin revisar» en el resto.
- Las **incidencias y los tickets** se cuentan al momento.
- La **última consulta** se pregunta al MCP del cliente al abrir la pantalla (`lib/retencion/ultima-consulta.ts`, sin IA, se guarda 5 minutos): con las fuentes que detectó Vigilancia o, si no sirven, con cualquier herramienta que liste llamadas o conversaciones sin argumentos. Se enseña la más reciente entre esa y la que vio Vigilancia; si no se sabe, el motivo.
- «No pudo contar» en la última revisión es `coverage.verificable = false`: no es lo mismo que cero conversaciones.
- La **web** sale del correo de empresa del contacto. Un administrador la cambia con el lápiz (`retencion_marca`, SQL en `prisma/CREATE_RETENCION_MARCA.sql`; se crea sola).
- El **logo** lo lee el servidor de la propia web del cliente (`lib/retencion/marca-logo.ts`): solo https y direcciones públicas, sin servicios de terceros. Se guarda un día en memoria.
- **MCP único** (botón de la portada, solo admin): un solo servidor MCP que reúne el MCP de todos los clientes en producción, para conectarlo una vez en ChatGPT, Claude o Cursor. Ver más abajo.

## Incidencias

El sistema de cada cliente avisa de sus fallos en `POST /api/webhooks/incidents` (`Authorization: Bearer <RETENCION_INCIDENTS_TOKEN>`).

| Campo del JSON | Columna de `retencion_incidents` | Qué es |
|---|---|---|
| `client_id` (obligatorio) | `proyecto_id` | Id del proyecto en el CRM |
| `error` (obligatorio) | `error_text` | El error tal cual, con sus saltos de línea |
| `explicacion` | `explicacion` | Qué ha pasado, en palabras sencillas |
| `posible_solucion` | `posible_solucion` | Cómo arreglarlo |
| `afectacion` | `afectacion` | `total`, `parcial`, `conversacion` o `ninguna` |
| `afectacion_detalle` | `afectacion_detalle` | A quién afecta y desde cuándo |

- Si falta un campo que no es obligatorio, se guarda igual y la respuesta lo dice en `avisos`. Los sistemas que solo mandan `error` y `client_id` siguen funcionando.
- Una `afectacion` que no se reconoce no se pierde: pasa a `afectacion_detalle` y sale en `avisos`.
- El mismo `error` abierto suma `occurrences`, guarda la última explicación y solución y se queda con la peor afectación. Solo se vuelve a avisar si sube a `parcial` o `total`.
- Código: `lib/retencion/incident-fields.ts` (campos y niveles), `incidents.ts` (base de datos), `incident-alerts.ts` (avisos), `incident-guide.ts` (guía que se descarga en «Conexión») y `components/retencion/IncidentsPanel.tsx`.
- SQL: `prisma/CREATE_RETENCION_INCIDENTS_WATCH.sql` (las columnas se crean solas).

## MCP único de clientes

Un servidor MCP propio del CRM (`/api/mcp/clientes/<token>`, Streamable HTTP sin sesión) que publica las herramientas de todos los MCP de clientes conectados en Retención.

- **Qué entra**: cada fila de `retencion_mcp_servers` con `estado = 'conectado'` de un proyecto en producción, sin las herramientas apagadas en ese proyecto. Las que están pendientes de iniciar sesión, con error o bloqueadas no salen (salen en `listar_clientes` con el motivo).
- **Nombres**: cada herramienta lleva delante el cliente (su empresa, sin tildes): `prestapro__listar_llamadas`, `preico__listar_leads`, `elias_y_munoz__resumen`. Si un cliente tiene varios MCP se añade el nombre del conector. Además hay `listar_clientes`.
- **Solo lectura**: cada llamada pasa por `callMcpTool`, que vuelve a comprobar en vivo que el MCP del cliente sigue siendo de solo lectura, y se reutiliza la conexión y el ritmo de cada cliente. Todas las herramientas se publican con `readOnlyHint: true`.
- **Acceso**: un enlace secreto. El token va en la URL (ChatGPT y Claude solo piden la URL) o en `Authorization: Bearer <token>` llamando a `/api/mcp/clientes`. Se guarda cifrado y con su huella SHA-256 en `retencion_mcp_unificado` (una fila, SQL en `prisma/CREATE_RETENCION_MCP_UNIFICADO.sql`; se crea sola), con el último uso y el número de consultas. «Cambiar enlace» invalida el anterior al momento; «Desactivar» borra la fila.
- **Conectarlo**: en ChatGPT, Ajustes → Aplicaciones y conectores → Ajustes avanzados → modo desarrollador → Crear, con la URL y «Sin autenticación». En Claude, Ajustes → Conectores → Añadir conector personalizado.
- Código: `lib/retencion/mcp/unificado.ts` (servidor y nombres, con test), `unificado-store.ts` (enlace y lista), `unificado-http.ts` (entrada HTTP), `pages/api/retencion/mcp-unificado.ts` (pantalla) y `components/retencion/McpUnificado.tsx`.

## Modelo mental (3 fases)

```
1. Auditoría (chat + skills CRM + Postgres SELECT opcional)
        ↓
2. CONTEXTO DEL PROYECTO (guardado, revisable/editable)
        ↓
3. Agente informe mensual (prompt editable + contexto + Postgres)
        ↓
   Informe markdown en retencion_monthly_reports
```

### Por qué existe la auditoría

Para **construir y guardar el contexto del proyecto**: documento que el equipo revisa cuando hay fallos. El chat no es la fuente de verdad; lo es `audit_knowledge`.

### Sistema de conocimiento CRM

Al iniciar la auditoría (o con «Cargar CRM»), el sistema recoge:

| Fuente | Contenido |
|--------|-----------|
| `proyectos` + addons / tech IDs | Identidad, timeline, flags |
| `leads.configuracion` (parseada) | Producto contratado, scope custom, notas |
| `contacts` | Cliente |
| `project_dev_onboarding` (+ docs) | Brief de desarrollo |
| `project_dev_tasks` | Tareas y entrega |
| `tickets` | Soporte |
| `engranaje5_kpis` | Métricas si existen |
| `crm_user_projects` | Developers asignados |

Eso se estructura en **13 secciones** fijas (`lib/retencion/knowledge/template.ts`), incluidas:

- **11. Coste manual antes de Buffalo** — tiempo, dinero, personas, PCs, herramientas
- **12. ROI y ahorro con Buffalo** — comparación vs mensualidad, payback, ROI %

### Skills del agente

| Skill | Tools |
|-------|--------|
| Ingestar CRM | `load_crm_knowledge`, `seed_knowledge_from_crm` |
| Baseline / ROI | entrevista + `merge_knowledge_section` (`baseline_manual`, `roi_ahorro`) |
| Estructurar | `merge_knowledge_section`, `save_knowledge` |
| Explorar DB cliente | `list_tables`, `describe_table`, `run_select` |
| Entrevista operativa | preguntas + merge |
| Persistencia | `save_knowledge` / merge |

Código: `lib/retencion/knowledge/*` + `lib/retencion/retention-agent.ts`.

### Tarjetas de validación (panel Contexto)

Tres tarjetas en verde cuando está OK:

1. **Base de datos** — Postgres conectado + schema/columnas documentadas  
2. **ROI / coste manual** — secciones 11–12 con tiempo, dinero, recursos y cálculo  
3. **Proyecto entendido** — producto/flujos/operativa útiles  

Se actualizan por heurística del contenido o con `update_audit_checklist` (agente). Botón «Pedir validación al agente».

Migración: re-ejecuta `prisma/CREATE_RETENCION_AGENT.sql` (añade `audit_checklist JSONB`).

### Informe mensual

Solo con contexto guardado. Usa:

1. Prompt base editable por proyecto (default curado: KPIs, ROI, fricciones, plan)
2. Contexto (`audit_knowledge`)
3. Postgres SELECT si está conectado

Tras generar: **Editar informe** + guardar (PATCH). En el prompt: **Restaurar default**.

## SQL a ejecutar

```bash
psql $DATABASE_URL -f prisma/CREATE_RETENCION_AGENT.sql
```

## APIs

| Ruta | Uso |
|------|-----|
| `GET/PATCH .../agent-config` | Config, DB URL, prompt, contexto. `start_audit` y `refresh_crm_knowledge` siembran CRM |
| `POST .../agent-chat` | Turno auditoría (tools CRM + Postgres) |
| `GET/POST/PATCH .../monthly-report` | Listar / generar / editar contenido guardado |

## Seguridad DB cliente

- Solo SELECT/WITH + txn read-only + timeout
- URL cifrada; al cliente solo host/dbname
