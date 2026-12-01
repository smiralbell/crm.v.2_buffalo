# Planificación: el calendario de todo el marketing

**Marketing → Planificación** es el calendario de todo lo que se hace en marketing, cada canal con su color:

| Canal | Qué se apunta | ¿Se publica solo? |
|---|---|---|
| Instagram | Reel, carrusel, post, historia | **Sí**, con la API oficial de Meta |
| TikTok | Vídeo | **Sí**, a través de Zernio |
| YouTube Shorts | Short o vídeo | **Sí**, a través de Zernio |
| LinkedIn | Post, carrusel, vídeo, artículo | No (se apunta y se publica a mano) |
| Blog | Artículo | Lo programa y publica el módulo **Blog**; aquí sale solo |
| Web | Landing, mejora SEO, tarea | No |
| Email outreach | Lanzar campaña, cambiar secuencia | No (se lanza en Warmbly) |
| Meta Ads, Cold calling, Eventos, Otro | Campañas, eventos, ponencias, tareas | No |

## Cómo se programa una publicación
1. **Nueva pieza** (o doble clic en un día) → canal → formato → título, día y hora.
2. Texto de la publicación y archivos (imagen o vídeo; carrusel de 2 a 10). En YouTube, título del vídeo. En TikTok, marcar la confirmación (lo exige TikTok).
3. **Publicar sola a su hora** → **Programar**. A esa hora (de Madrid) el CRM la publica y la pasa a «Publicado» con su enlace. Si falla, sale en rojo con el motivo y se puede **Reintentar**.
4. También hay **Publicar ahora**.

Se puede arrastrar una pieza a otro día. En el móvil se ve como agenda.

## Qué hace falta en el servidor
- `NEXT_PUBLIC_BASE_URL` = dirección pública del CRM (https). Los archivos se guardan en el CRM y Meta y Zernio los descargan de ahí.
- **Instagram:** el token de Meta (`META_INSTAGRAM_TOKEN`) tiene que llevar también el permiso **`instagram_content_publishing`** (además de los de leer). En Business Suite → Usuarios del sistema → Buffalo Informes → Generar identificador → marcar también `instagram_content_publishing` → poner el nuevo token en `META_INSTAGRAM_TOKEN`.
- **YouTube y TikTok:** `ZERNIO_API_KEY` (el mismo de las estadísticas). En Zernio, las cuentas conectadas tienen que tener permiso de publicar.
- La publicación automática mira cada minuto. `PLAN_PUBLISH=0` la apaga. Cron externo opcional: `GET/POST {APP_URL}/api/cron/plan-publish` con `Authorization: Bearer <CRON_SECRET>`.

## Límites
- Imágenes JPG, PNG o WebP hasta 8 MB; vídeos MP4 o MOV hasta 200 MB.
- Instagram: texto hasta 2.200 caracteres; reels y vídeos se procesan en Meta (pueden tardar unos minutos).
- TikTok: vídeo de 3 s a 10 min, vertical; se publica público con comentarios, dúos y stitch.
- YouTube: título hasta 100 caracteres; un vídeo vertical de 3 minutos o menos es un Short.
