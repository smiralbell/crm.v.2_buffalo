import type { NextApiRequest, NextApiResponse } from 'next'
import formidable from 'formidable'
import { readFile } from 'fs/promises'
import { requireMarketingAPI } from '@/lib/auth'
import { MAX_VIDEO_BYTES, saveMedia } from '@/lib/marketing/plan-media'

export const config = { api: { bodyParser: false } }

/** Sube una imagen o un vídeo para una pieza de Planificación (multipart, campo «file»). Devuelve su dirección pública. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let user
  try {
    user = await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const files = await new Promise<formidable.File[]>((resolve, reject) => {
      const form = formidable({ multiples: true, maxFileSize: MAX_VIDEO_BYTES })
      form.parse(req, (err, _f, fl) => {
        if (err) return reject(new Error(/maxFileSize|exceeded/i.test(String(err.message)) ? 'El archivo es demasiado grande (máximo 200 MB)' : 'No se pudo leer el archivo'))
        const raw = fl.file || fl.files
        resolve(Array.isArray(raw) ? raw : raw ? [raw] : [])
      })
    })
    if (!files.length) return res.status(400).json({ error: 'No ha llegado ningún archivo' })
    const out = []
    for (const f of files) {
      out.push(
        await saveMedia({
          name: (f.originalFilename || 'archivo').trim() || 'archivo',
          mime: f.mimetype || 'application/octet-stream',
          buffer: await readFile(f.filepath),
          by: user.email ?? null,
        })
      )
    }
    return res.status(200).json({ media: out })
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo subir' })
  }
}
