/** Planificación → publicaciones: qué se manda a Instagram (API de Meta) y a Zernio (YouTube y TikTok). Puro, sin red. */
import type { PlanItem, PlanMedia } from '@/lib/marketing/plan.types'

/** Fecha y hora (Madrid) en que toca publicar una pieza. Sin hora: a las 10:00. */
export function publishAt(item: Pick<PlanItem, 'fecha' | 'hora'>): Date {
  const [y, m, d] = item.fecha.split('-').map(Number)
  const [hh, mm] = (item.hora || '10:00').split(':').map(Number)
  // Desfase de Madrid ese día: +2 en verano (último domingo de marzo → último domingo de octubre), +1 el resto
  const lastSunday = (month: number) => {
    const last = new Date(Date.UTC(y, month, 0))
    return last.getUTCDate() - last.getUTCDay()
  }
  const summer = (m > 3 || (m === 3 && d >= lastSunday(3))) && (m < 10 || (m === 10 && d < lastSunday(10)))
  return new Date(Date.UTC(y, m - 1, d, hh - (summer ? 2 : 1), mm))
}

/** Lo que le falta a una pieza para poder publicarse sola. Vacío = lista. */
export function publishProblems(item: Pick<PlanItem, 'canal' | 'formato' | 'media' | 'texto' | 'tiktok_ok'>): string[] {
  const out: string[] = []
  const media = item.media ?? []
  const videos = media.filter((m) => m.kind === 'video')
  const images = media.filter((m) => m.kind === 'image')
  if (item.canal === 'instagram') {
    if (!media.length) out.push('Falta la imagen o el vídeo')
    if (item.formato === 'reel' && videos.length !== 1) out.push('Un reel lleva exactamente un vídeo')
    if (item.formato === 'post' && media.length !== 1) out.push('Un post lleva una sola imagen o vídeo')
    if (item.formato === 'carrusel' && (media.length < 2 || media.length > 10)) out.push('Un carrusel lleva de 2 a 10 imágenes o vídeos')
    if (item.formato === 'historia' && media.length !== 1) out.push('Una historia lleva una sola imagen o vídeo')
    if ((item.texto || '').length > 2200) out.push('El texto de Instagram admite como mucho 2.200 caracteres')
  } else if (item.canal === 'youtube' || item.canal === 'tiktok') {
    if (videos.length !== 1 || images.length) out.push('Hace falta un solo vídeo')
    if (item.canal === 'tiktok' && !item.tiktok_ok) out.push('Falta confirmar que has revisado el vídeo (lo exige TikTok)')
    if (item.canal === 'tiktok' && (item.texto || '').length > 2200) out.push('El texto de TikTok admite como mucho 2.200 caracteres')
  } else {
    out.push('Este canal no se publica solo desde aquí')
  }
  return out
}

export type IgStep =
  | { kind: 'single'; params: Record<string, string>; video: boolean }
  | { kind: 'carousel'; children: { params: Record<string, string>; video: boolean }[]; params: Record<string, string> }

const mediaParam = (m: PlanMedia): Record<string, string> => (m.kind === 'video' ? { video_url: m.url } : { image_url: m.url })

/** Contenedores de Instagram (Graph API): reel, post, historia o carrusel. */
export function igSteps(item: Pick<PlanItem, 'formato' | 'media' | 'texto'>): IgStep {
  const caption = item.texto || ''
  const media = item.media ?? []
  if (item.formato === 'carrusel') {
    return {
      kind: 'carousel',
      children: media.map((m) => ({ params: { ...mediaParam(m), is_carousel_item: 'true', ...(m.kind === 'video' ? { media_type: 'VIDEO' } : {}) }, video: m.kind === 'video' })),
      params: { media_type: 'CAROUSEL', caption },
    }
  }
  const m = media[0]
  if (item.formato === 'historia') return { kind: 'single', params: { media_type: 'STORIES', ...mediaParam(m) }, video: m.kind === 'video' }
  if (item.formato === 'reel' || m.kind === 'video') return { kind: 'single', params: { media_type: 'REELS', video_url: m.url, caption, share_to_feed: 'true' }, video: true }
  return { kind: 'single', params: { image_url: m.url, caption }, video: false }
}

/** Cuerpo de POST /v1/posts de Zernio para publicar ya en YouTube o TikTok. */
export function zernioPostBody(item: Pick<PlanItem, 'id' | 'canal' | 'titulo' | 'texto' | 'media' | 'yt_titulo'>, accountId: string, tiktokPrivacy = 'PUBLIC_TO_EVERYONE') {
  const video = (item.media ?? []).find((m) => m.kind === 'video')!
  const base = {
    content: item.texto || item.titulo,
    mediaItems: [{ url: video.url, type: 'video' }],
    publishNow: true,
    externalId: `crm-plan-${item.id}`,
  }
  if (item.canal === 'youtube') {
    return {
      ...base,
      platforms: [
        {
          platform: 'youtube',
          accountId,
          platformSpecificData: { title: (item.yt_titulo || item.titulo).slice(0, 100), visibility: 'public', madeForKids: false, categoryId: '28' },
        },
      ],
    }
  }
  return {
    ...base,
    platforms: [
      {
        platform: 'tiktok',
        accountId,
        platformSpecificData: {
          tiktokSettings: {
            privacy_level: tiktokPrivacy,
            allow_comment: true,
            allow_duet: true,
            allow_stitch: true,
            content_preview_confirmed: true,
            express_consent_given: true,
            video_cover_timestamp_ms: 1000,
          },
        },
      },
    ],
  }
}
