# Redes sociales: conectar Instagram, Zernio y LinkedIn con el CRM

La pantalla **Marketing → Orgánico** tiene Total, Web, Instagram, YouTube Shorts, TikTok, LinkedIn y Blog. Enseña lo que sale del propio CRM (leads y el calendario de Planificación) y los resultados de cada red en cuanto llegan datos. Solo datos reales.

**Fuentes (actualizado 30-nov-2026)**
| Red | Fuente | Cuenta |
|---|---|---|
| Instagram | **API oficial de Meta** (el CRM la lee solo) | @buffalo.ia (oficial, no la TV) |
| YouTube Shorts | **Zernio** | buffaloia (oficial) |
| TikTok | **Zernio** | buffaloia (oficial; mejor conectada como cuenta de empresa para tener tiempo visto) |
| LinkedIn | A mano desde la pantalla | — |

Cada red viene de **una sola** fuente: no mandar Instagram desde Zernio ni por el webhook, o se contaría dos veces. Metricool se descartó para Instagram: su API solo está en los planes Advanced y Custom.

## Instagram: API oficial de Meta, sin webhook

El CRM pide las publicaciones y sus estadísticas a Meta él solo (`lib/marketing/instagram.ts`) cada 3 horas (últimos 45 días), y con el botón «Sincronizar Instagram» en **Marketing → Orgánico → Instagram**. También hay `/api/cron/instagram-sync` con `CRON_SECRET`.

### Pasos (una vez)
1. **Instagram profesional:** en la app de Instagram de @buffalo.ia → Configuración → Tipo de cuenta y herramientas → cuenta de **empresa** (o creador).
2. **Vincular con la página de Facebook:** en Meta Business Suite (business.facebook.com) → Configuración → Cuentas → Cuentas de Instagram → añadir @buffalo.ia y conectarla a la página de Buffalo.
3. **App de Meta:** la que ya usa el CRM para Meta Ads y los formularios (developers.facebook.com → Mis apps). Tiene que estar en el mismo Business Manager. Si pide casos de uso, añadir el de Instagram («Gestionar mensajes y contenido de Instagram» / Instagram Graph API con inicio de sesión de Facebook).
4. **Usuario del sistema:** Business Manager → Configuración del negocio → Usuarios → **Usuarios del sistema** → el que ya exista para el CRM (o uno nuevo, rol Administrador) → **Asignar activos**: la página de Buffalo y la cuenta de Instagram @buffalo.ia (control total o al menos ver estadísticas).
5. **Token:** en ese usuario del sistema → **Generar nuevo token** → elegir la app → caducidad **Nunca** → marcar `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement` (y `business_management`; si se quiere el mismo token para Meta Ads, también `ads_read`). Copiar el token.
6. **Servidor** (EasyPanel → variables de entorno): `META_INSTAGRAM_TOKEN=<el token>`. Reiniciar. (`META_INSTAGRAM_ID` es opcional: el CRM busca solo la cuenta de Instagram de la página.)
7. **Probar:** Marketing → Orgánico → Instagram → «Sincronizar Instagram». Si falta algo, el mensaje lo dice (token caducado, permisos que faltan o página sin Instagram vinculado).

## YouTube Shorts y TikTok: Zernio, sin webhook

El CRM pide los datos a la API de Zernio él solo (`lib/marketing/zernio.ts`) cada 3 horas (últimos 90 días) y con el botón «YouTube/TikTok» de la cabecera. También hay `/api/cron/zernio-sync` con `CRON_SECRET`. Zernio es gratis hasta 2 cuentas conectadas y la API y la analítica van incluidas.

1. En zernio.com, conectar el canal de YouTube **buffaloia** y la cuenta de TikTok **buffaloia** (mejor como cuenta de empresa: da tiempo visto, compartidos y visitas al perfil).
2. https://zernio.com/dashboard/api-keys → crear una clave (`sk_…`).
3. Servidor: `ZERNIO_API_KEY=<la clave>` y reiniciar.
4. Marketing → Orgánico → YouTube Shorts o TikTok → botón «YouTube/TikTok».

Qué trae: cada vídeo (también los publicados fuera de Zernio) con vistas, me gusta, comentarios, compartidos, guardados, duración y tiempo medio visto, y los seguidores por día (`GET /v1/analytics`, `GET /v1/accounts/follower-stats`). En YouTube, los vídeos de más de 3 minutos cuentan como «vídeo» y el resto como «short».

### Qué trae Instagram
- Cada reel, post, carrusel e historia activa: vistas, alcance, me gusta, comentarios, compartidos, guardados, seguidores que trajo, visitas al perfil y, en reels, el tiempo medio visto.
- Seguidores de hoy y ganados cada día (Instagram da como mucho los últimos 30 días; a partir de ahí se van guardando).
- No da: duración del vídeo ni % que se salta los primeros segundos. La retención se calcula cuando hay duración.
- Si una métrica no existe en la versión de la API (Meta las va cambiando), se prueban de una en una y se usan las que funcionan.

## 1. Configuración
- Variable de entorno: `SOCIAL_INGEST_SECRET`, aleatoria y de **al menos 24 caracteres**. Sin ella la dirección responde `503`.
- `POST https://crm.buffaloia.com/api/webhooks/social`
- Cabeceras: `Authorization: Bearer <SOCIAL_INGEST_SECRET>`, `Content-Type: application/json`
- Respuestas: `200 {"ok":true,"saved":{...}}` · `400` dice qué campo falla · `401` clave incorrecta.
- **Reenviar no duplica:** cada publicación se guarda por `network` + `external_id`, y cada cuenta por día. Lo más simple: una vez al día (o cada pocas horas) mandar las publicaciones de los **últimos 45 días** con sus números actualizados y la foto de cada cuenta de hoy. Una llamada por fuente (`"source": "zernio"` o `"metricool"`).

## 2. Qué mandar

```json
{
  "source": "zernio",
  "posts": [
    {
      "network": "youtube",
      "external_id": "oXtb34VuJR0",
      "account": "buffaloia",
      "url": "https://www.youtube.com/watch?v=oXtb34VuJR0",
      "published_at": "2026-12-02T07:30:16Z",
      "formato": "short",
      "texto": "Contratar a otra persona no lo arregla…",
      "miniatura": "https://i.ytimg.com/vi/oXtb34VuJR0/maxresdefault.jpg",
      "duracion_s": 19,
      "vistas": 470,
      "alcance": null,
      "me_gusta": 9,
      "comentarios": 1,
      "compartidos": 0,
      "guardados": null,
      "tiempo_medio_s": 8.2,
      "retencion_pct": null,
      "salto_pct": null,
      "seguidores_nuevos": 2,
      "visitas_perfil": null,
      "clics": null,
      "plan_item_id": null
    }
  ],
  "accounts": [
    { "fecha": "2026-12-02", "network": "youtube", "account": "buffaloia", "seguidores": 96, "seguidores_nuevos": 1, "alcance": null, "visitas_perfil": null }
  ]
}
```

- `network`: `instagram`, `youtube`, `tiktok` o `linkedin`. `formato`: `reel`, `carrusel`, `post`, `historia`, `short` o `video`.
- Obligatorios: `network`, `external_id`, `published_at`, `formato`. El resto, `null` o fuera si la red no lo da.
- Los totales de cada publicación son **acumulados hasta hoy** (no del día).
- `seguidores_nuevos` en `accounts` es **lo ganado ese día** (puede ser negativo).
- `plan_item_id` (opcional): el id de la pieza de Planificación. Si no se manda, el CRM la une solo: por el enlace que se ponga en la pieza o por misma red y fecha (±1 día, si solo hay una candidata).
- **Miniaturas:** los enlaces de Meta caducan. Si Zernio/Metricool dan una URL estable, mejor esa.

## 3. Cómo sacarlo de cada herramienta

**Zernio** (YouTube y TikTok) · `GET /v1/analytics?platform=youtube|tiktok&fromDate=…` (o el webhook `analytics.synced` + `GET /v1/analytics/delta`):
| CRM | Zernio |
|---|---|
| `external_id` | `platforms[0].platformPostId` |
| `url` · `miniatura` · `texto` | `platformPostUrl` · `thumbnailUrl` · `content` |
| `vistas` · `me_gusta` · `comentarios` · `compartidos` · `guardados` · `alcance` | `analytics.views` · `likes` · `comments` · `shares` · `saves` · `reach` |
| `duracion_s` | `analytics.videoDurationSeconds` |
| `tiempo_medio_s` | `analytics.igReelsAvgWatchTime` / 1000 (viene en ms) |
| `seguidores_nuevos` · `visitas_perfil` · `clics` | `analytics.follows` · `profileViews` · `websiteClicks` |
| `formato` | YouTube → `short`; TikTok → `video` |
| `accounts` | `GET /v1/accounts/follower-stats` |

**Metricool** (Instagram @buffalo.ia), conectores `reels`, `posts`, `stories` y `evolution`:
| CRM | Metricool |
|---|---|
| `external_id` · `url` · `miniatura` · `texto` | `reelId` / id del post · `url` · `imageUrl` · `content` |
| `vistas` · `alcance` · `me_gusta` · `comentarios` · `compartidos` · `guardados` | `views` · `reach` · `likes` · `comments` · `shares` · `saved` (orgánico) |
| `duracion_s` · `tiempo_medio_s` | `durationSeconds` · `averageWatchTime` |
| `retencion_pct` | `retention` (% medio del vídeo visto) |
| `salto_pct` | `reelsSkipRate` (% que se va en los primeros 3 s) |
| `formato` | reels → `reel`; carrusel → `carrusel`; foto → `post`; historias → `historia` |
| `accounts` (evolution) | `followers` · `followersGained` − `followersLost` · `reach` |

No usar los campos marcados como «Deprecated» en Metricool.

## 4. Qué hace el CRM
- **Leads y reuniones** de cada red: salen del CRM (canal del lead, automático o confirmado).
- **Retención («se ve»):** la de Metricool; si no llega, `tiempo_medio_s ÷ duracion_s`.
- **Qué funciona:** compara las vistas medias por pilar (del calendario), por formato y por duración de vídeo.
- **Calendario y resultados:** cada pieza de Planificación con su publicación; las de LinkedIn (o las que no se unan) se apuntan a mano con «Apuntar resultados».
- **Avisos:** piezas atrasadas, publicadas sin resultados, redes sin datos y vídeos que se ven poco.

## 5. Tablas (nuevas)
`social_posts`, `social_accounts_daily`, `social_sync`. SQL en `prisma/CREATE_SOCIAL.sql`.

## 6. Probar
```bash
curl -X POST "$CRM/api/webhooks/social" -H "Authorization: Bearer $SOCIAL_INGEST_SECRET" -H "Content-Type: application/json" \
  -d '{"source":"zernio","posts":[{"network":"youtube","external_id":"prueba","published_at":"2026-12-01T08:00:00Z","formato":"short","vistas":1}]}'
```
Borrar la prueba: `DELETE FROM social_posts WHERE external_id = 'prueba';`
