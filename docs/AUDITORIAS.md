# Auditorías con clientes

Leads → **Auditorías** (`/leads/auditorias`). Todo lo de una reunión con un cliente en un solo sitio.

## 1. Preauditoría (antes)

1. Cada 5 minutos el CRM mira las reuniones de los próximos 30 días en Google Calendar (cuenta de la agencia), Cal.com y cold calling. Las reconoce **por el correo del lead** (el principal o uno adicional); coincidir en la hora no basta. Los leads con proyecto ya son clientes y no se registran solos.
2. Si es la **primera** reunión con ese lead, se investiga sola: lo que hay en el CRM, su web y lo público de internet. El resultado son 4 párrafos como mucho, el detalle por áreas (cada dato, «confirmado» con su fuente o «deducido»), las fuentes y lo que conviene preguntar.
3. **30 minutos antes** sale un WhatsApp a los socios (aviso `preauditoria_reunion`; salta las horas de silencio). Si la investigación no ha terminado, espera hasta 10 minutos antes y sale con lo que haya.
4. En la ficha del lead hay una alerta con el resumen: se puede cerrar y desaparece sola al acabar la reunión. También queda como nota en su historial.

Código: `lib/auditoria/` (`detectar.ts`, `preauditoria.ts`, `planificador.ts`, `store.ts`). El planificador es el de los avisos (`lib/notifications/notify.ts`), que arranca cuando alguien abre el CRM después de un despliegue.

### LinkedIn

LinkedIn prohíbe leer sus páginas con programas (condiciones de uso, 8.2) y su API oficial no da perfiles ajenos. Por eso el CRM **nunca abre linkedin.com**: usa lo que publican los buscadores y, si alguien pega el texto del perfil en la sala, lo tiene en cuenta.

### Configuración

| Variable | Para qué |
|---|---|
| `OPENROUTER_API_KEY` | La investigación. La cuenta tiene que poder usar las herramientas `web_search` y `web_fetch` de OpenRouter; si no, se hace solo con el CRM y la web, y se avisa en pantalla |
| `AUDITORIA_MODEL` | Opcional. Modelo de la investigación (por defecto, `OPENROUTER_MODEL_HEAVY`) |
| Google Calendar conectado con la cuenta de la agencia | Detectar las reuniones |
| `WHATSAPP_AGENT`, `WHATSAPP_AGENT_NUMBERS`, `EVOLUTION_*` | El aviso de 30 minutos antes |

Tablas: `prisma/CREATE_AUDITORIAS.sql` (se crean solas).
