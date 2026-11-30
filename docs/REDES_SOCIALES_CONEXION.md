# Redes sociales: conectar Zernio y Metricool con el CRM

La pantalla **Marketing → Orgánico → Redes sociales** ya está hecha. Ahora mismo enseña lo que sale del propio CRM (leads de redes y el calendario de Planificación); los resultados aparecen en cuanto llegan datos. El botón «Ver ejemplo» la enseña con datos inventados.

**Fuentes acordadas (30-nov-2026)**
| Red | Fuente | Cuenta |
|---|---|---|
| Instagram | **Metricool** | @buffalo.ia (oficial, no la TV) |
| YouTube Shorts | **Zernio** | buffaloia (oficial) |
| TikTok | **Zernio** | buffaloia (oficial; mejor conectada como cuenta de empresa para tener tiempo visto) |
| LinkedIn | A mano desde la pantalla | — |

Cada red viene de **una sola** fuente: no mandar YouTube desde Metricool ni Instagram desde Zernio, o se contaría dos veces.

## Instagram (Metricool): conexión directa, sin webhook

Desde el 30-nov-2026 el CRM pide los datos a Metricool él solo (`lib/marketing/metricool.ts`). No hace falta montar nada que mande datos a `/api/webhooks/social` para Instagram.

1. Plan de Metricool **Advanced o Custom** (Free y Starter no tienen API).
2. En Metricool: **Ajustes de la cuenta → API** → copiar el token.
3. Abrir la marca de Buffalo en Metricool y copiar `blogId` y `userId` de la URL (`…?blogId=1234567&userId=7654321`).
4. En el servidor (EasyPanel → variables de entorno): `METRICOOL_USER_TOKEN`, `METRICOOL_USER_ID`, `METRICOOL_BLOG_ID` (y opcional `METRICOOL_IG_ACCOUNT=buffalo.ia`). Reiniciar.
5. En **Marketing → Orgánico → Instagram** pulsar «Sincronizar Instagram». Después se actualiza solo cada 3 horas (últimos 45 días). También hay `/api/cron/metricool-sync` con `CRON_SECRET`.

Qué trae: reels (`/v2/analytics/reels/instagram`), posts y carruseles (`/v2/analytics/posts/instagram`), historias (`/v2/analytics/stories/instagram`) y, si Metricool la da con la métrica `followers`, la serie diaria de seguidores (`/v2/analytics/timelines`). Si historias o seguidores fallan, el resto se guarda igual y el aviso sale junto al botón.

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
