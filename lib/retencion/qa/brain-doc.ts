import type { Brain, BrainItemBase } from './types'

/**
 * El cerebro como documento descargable (Markdown): se lee en cualquier editor y se puede pasar a PDF o Word.
 * Lleva todo el detalle, de dónde sale cada dato y si se pudo comprobar contra su fuente.
 */

const VERIFICADO: Record<NonNullable<BrainItemBase['verificado']>, string> = {
  si: 'comprobado en la fuente',
  parcial: 'fuente encontrada, frase no localizada',
  no: 'sin comprobar',
}

const una = (t: string) => t.replace(/\s+/g, ' ').trim()

function itemMd(titulo: string, it: BrainItemBase, lineas: string[] = []): string {
  const partes = [`### ${titulo}`]
  for (const l of lineas) if (l) partes.push(l)
  if (it.detalle) partes.push('', it.detalle.trim())
  const meta: string[] = []
  if (it.fuentes.length) meta.push(`Fuentes: ${it.fuentes.join(' · ')}`)
  if (it.cita) meta.push(`Cita: «${una(it.cita)}»`)
  if (it.verificado) meta.push(`Comprobación: ${VERIFICADO[it.verificado]}`)
  if (meta.length) partes.push('', ...meta.map((m) => `> ${m}`))
  return partes.join('\n')
}

function seccion(titulo: string, items: string[]): string {
  return items.length ? `## ${titulo} (${items.length})\n\n${items.join('\n\n')}` : ''
}

export function brainToMarkdown(brain: Brain, opts: { proyecto: string; version: number; fecha?: Date }): string {
  const fecha = (opts.fecha || new Date()).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })
  const id = brain.identidad
  const identidad = (
    [
      ['Negocio', id.negocio],
      ['Asistente', id.asistente],
      ['Tono', id.tono],
      ['Horario', id.horario],
      ['Contacto', id.contacto],
    ] as const
  )
    .filter(([, v]) => v)
    .map(([k, v]) => `- **${k}:** ${v}`)

  const bloques = [
    `# Cerebro de ${opts.proyecto}`,
    `Versión ${opts.version} · generado el ${fecha}`,
    brain.resumen ? `## Resumen\n\n${brain.resumen}` : '',
    identidad.length ? `## Identidad\n\n${identidad.join('\n')}` : '',
    brain.objetivos.length ? `## Objetivos\n\n${brain.objetivos.map((o) => `- ${o}`).join('\n')}` : '',
    seccion(
      'Entradas',
      brain.entradas.map((e) => itemMd(e.nombre, e, [`Quién la inicia: ${e.disparador} · Canal: ${e.canal || '—'}`]))
    ),
    seccion(
      'Agentes',
      brain.agentes.map((a) =>
        itemMd(a.nombre, a, [
          a.rol ? `Rol: ${a.rol}` : '',
          `Canal: ${a.canal || '—'} · Modelo: ${a.modelo || '—'}`,
          a.herramientas.length ? `Herramientas: ${a.herramientas.join(', ')}` : '',
        ])
      )
    ),
    seccion(
      'Herramientas',
      brain.herramientas.map((h) =>
        itemMd(h.nombre, h, [h.que_hace ? `Qué hace: ${h.que_hace}` : '', h.efecto_real ? '**Efecto real**' + (h.destino ? ` → ${h.destino}` : '') : h.destino ? `Destino: ${h.destino}` : ''])
      )
    ),
    seccion('Flujos', brain.flujos.map((f) => itemMd(f.nombre, f, [f.pasos.length ? `Pasos: ${f.pasos.join(' → ')}` : '']))),
    seccion('Modelos y voces', brain.modelos.map((m) => itemMd(m.nombre, m, [`Tipo: ${m.tipo} · Proveedor: ${m.proveedor || '—'}`, m.uso ? `Uso: ${m.uso}` : '']))),
    seccion('Integraciones', brain.integraciones.map((i) => itemMd(i.nombre, i, [i.uso ? `Uso: ${i.uso}` : '']))),
    seccion('Modos', brain.modos.map((m) => itemMd(m.nombre, m, [m.efecto ? `Efecto: ${m.efecto}` : '']))),
    seccion('Conocimiento', brain.conocimiento.map((c) => itemMd(c.nombre, c))),
    brain.normas_propuestas.length
      ? `## Normas propuestas (${brain.normas_propuestas.length})\n\n${brain.normas_propuestas
          .map((n) => `- **${n.regla}** (${[n.area, n.canal, `gravedad ${n.gravedad}`].filter(Boolean).join(' · ')})${n.origen ? ` — ${n.origen}` : ''}`)
          .join('\n')}`
      : '',
    brain.huecos.length ? `## Huecos: lo que no se ha podido saber (${brain.huecos.length})\n\n${brain.huecos.map((h) => `- ${h}`).join('\n')}` : '',
  ]

  const c = brain.cobertura
  if (c) {
    bloques.push(
      `## Cobertura\n\n- Archivos leídos: ${c.archivos_leidos} de ${c.archivos_relevantes}${c.fuera_por_tope ? ` (${c.fuera_por_tope} fuera por el tope de tamaño)` : ''}\n- Datos comprobados contra su fuente: ${c.verificados} de ${c.datos} (${c.parciales} a medias, ${c.sin_comprobar} sin comprobar)\n- Huecos cerrados en la segunda pasada: ${c.huecos_cerrados}${c.fallidos.length ? `\n- Archivos que no se pudieron leer: ${c.fallidos.join(', ')}` : ''}`
    )
  }
  const p = brain.prueba
  if (p) {
    bloques.push(`## Examen del cerebro\n\nNota: **${p.nota} / 100** (${p.aciertos} bien, ${p.parciales} a medias, ${p.fallos} mal)`)
  }
  return bloques.filter(Boolean).join('\n\n') + '\n'
}

/** Nombre de archivo seguro: «cerebro-clinica-sol-v3.md». */
export function brainFileName(proyecto: string, version: number): string {
  const limpio = proyecto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
  return `cerebro-${limpio || 'proyecto'}-v${version}.md`
}
