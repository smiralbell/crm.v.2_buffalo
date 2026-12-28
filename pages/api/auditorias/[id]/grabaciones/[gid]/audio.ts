import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { guardarTrozo, indiceAudio, leerGrabacion, trozoAudio } from '@/lib/auditoria/grabaciones'
import { leerRango } from '@/lib/auditoria/rango'

export const config = { api: { bodyParser: false, responseLimit: false } }

const MAX = 16 * 1024 * 1024

/** POST ?seq=&ms=: guarda un trozo de audio · GET: el audio entero (admite saltar a un punto; ?bajar=1 lo descarga). */
export default rutaAuditoria(async (req, res) => {
  const r = await reunionDeLaRuta(req)
  const g = await leerGrabacion(r.id, String(req.query.gid))
  if (!g) throw new ErrorVisible('Esa grabación ya no existe', 404)

  if (req.method === 'POST') {
    const seq = Number(req.query.seq)
    const ms = Number(req.query.ms)
    if (!Number.isInteger(seq) || seq < 0 || !Number.isFinite(ms) || ms < 0) throw new ErrorVisible('Trozo de audio no válido')
    if (g.audio_borrado) throw new ErrorVisible('El audio de esta grabación se ha borrado', 410)
    const partes: Buffer[] = []
    let total = 0
    for await (const p of req as AsyncIterable<Buffer>) {
      total += p.length
      if (total > MAX) throw new ErrorVisible('Trozo de audio demasiado grande', 413)
      partes.push(p)
    }
    if (total) await guardarTrozo(g.id, seq, Buffer.concat(partes), Math.min(Math.round(ms), 2 ** 31 - 1))
    return res.json({ ok: true })
  }

  if (req.method !== 'GET') throw new ErrorVisible('Método no permitido', 405)
  const indice = await indiceAudio(g.id)
  const total = indice.reduce((n, t) => n + t.bytes, 0)
  if (!total) throw new ErrorVisible('Esta grabación no tiene audio guardado', 404)
  const rango = leerRango(req.headers.range, total)
  if (rango === 'fuera') {
    res.setHeader('Content-Range', `bytes */${total}`)
    return res.status(416).end()
  }
  const { desde, hasta } = rango ?? { desde: 0, hasta: total - 1 }
  res.status(rango ? 206 : 200)
  res.setHeader('Content-Type', g.mime.split(';')[0])
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Content-Length', String(hasta - desde + 1))
  res.setHeader('Cache-Control', 'private, no-store')
  if (rango) res.setHeader('Content-Range', `bytes ${desde}-${hasta}/${total}`)
  if (req.query.bajar) {
    const ext = g.mime.includes('mp4') ? 'm4a' : g.mime.includes('ogg') ? 'ogg' : 'webm'
    res.setHeader('Content-Disposition', `attachment; filename="reunion-${r.inicio.slice(0, 10)}-${g.orden}.${ext}"`)
  }
  let pos = 0
  for (const t of indice) {
    const ini = pos
    pos += t.bytes
    if (pos <= desde) continue
    if (ini > hasta || res.destroyed) break
    const datos = await trozoAudio(g.id, t.seq)
    const parte = datos.subarray(Math.max(0, desde - ini), Math.min(t.bytes, hasta - ini + 1))
    if (!res.write(parte)) await new Promise<void>((ok) => (res.once('drain', ok), res.once('close', ok)))
  }
  return res.end()
})
