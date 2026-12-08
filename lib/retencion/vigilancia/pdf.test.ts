import { writeFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { clean, nombreCorto } from '@/components/retencion/VigilanciaPDF'
import { preguntas, summarizeExperiencia } from '@/lib/retencion/vigilancia/experiencia'
import { renderDailyPdf, renderWeeklyPdf } from './pdf'
import type { ConvReview, VigRun, VigWeekly } from './types'

// Datos inventados: ninguna persona real
const PROYECTO = 'Sistema Integral Omnicanal de Atención y Gestión de Leads para Ejemplo Jurídicos'

function conv(i: number, veredicto: ConvReview['veredicto']): ConvReview {
  return {
    fuente: 'whatsapp',
    conv_id: `+3460000${String(1000 + i)}`,
    at: '2026-12-07T09:15:00Z',
    veredicto,
    nota: veredicto === 'error' ? null : 4,
    motivo: veredicto === 'incumple' ? 'Prometió un resultado del caso → no se puede garantizar.' : 'Atención correcta y sin datos inventados. ✅',
    evidencia: null,
    normas: veredicto === 'incumple' ? ['N-12'] : [],
    mejora: veredicto === 'incumple' ? 'No prometer plazos ni resultados.' : null,
    verificacion: veredicto === 'incumple' ? 'Confirmado por una segunda lectura.' : null,
    hallazgos:
      veredicto === 'incumple' || veredicto === 'dudosa'
        ? [{ codigo: 'N-12', regla: 'No garantizar el resultado de un caso.', resultado: veredicto === 'incumple' ? 'incumple' : 'duda', porque: 'Dijo que el caso estaba ganado.', cita: 'Tranquilo, esto lo ganamos seguro' }]
        : [],
    contacto: { nombre: `Persona Inventada ${i}`, telefono: `+3460000${String(1000 + i)}`, dni: '00000000T', email: `persona${i}@ejemplo.test` },
    actividad: { conversaciones: 1, mensajes: 12, llamadas: i % 3 === 0 ? 1 : 0, primera: '2026-12-07T09:00:00Z', ultima: '2026-12-07T09:15:00Z' },
    experiencia:
      veredicto === 'error'
        ? null
        : {
            inicio: 'neutro',
            final: i % 5 ? 'positivo' : 'negativo',
            satisfaccion_inicio: 0,
            satisfaccion_final: i % 5 ? 0.5 : -0.6,
            peticion: i % 2 ? 'cita' : 'precio',
            resuelta: i % 4 ? 'si' : 'no',
            detalle_resolucion: 'Quería saber el precio y no se lo dijeron.',
            friccion: i % 7 ? [] : ['no_le_entienden'],
            naturalidad: i % 6 ? 4 : 2,
            naturalidad_motivos: i % 6 ? [] : ['respuestas_largas'],
            derivada: i % 8 === 0,
            motivo_derivacion: i % 8 === 0 ? 'cierre_comercial' : null,
            detalle_derivacion: i % 8 === 0 ? 'Aceptó el estudio previo.' : null,
            causa_derivacion: i % 8 === 0 ? 'proceso' : null,
            sistema: { despacho: i % 13 === 0, transferida: false, log: i % 9 === 0 ? { repeated_input: 1 } : {} },
          },
  } as ConvReview
}

const convs = [conv(1, 'incumple'), conv(2, 'incumple'), conv(3, 'dudosa'), ...Array.from({ length: 40 }, (_, i) => conv(i + 4, 'bien')), conv(50, 'error')]

const run = {
  id: 'r1',
  proyecto_id: 'p1',
  day: '2026-12-07',
  status: 'done',
  estado: 'rojo',
  razones: ['2 conversaciones incumplen una norma', '1 queda sin revisar'],
  coverage: { verificable: true, total: 44, revisadas: 43, sin_leer: 1, encontradas: 44, recortado: false, motivo: null, desde: '2026-12-06T07:00:00Z', hasta: '2026-12-07T07:00:00Z' },
  metrics: { bien: 40, incumplen: 2, dudosas: 1, sin_leer: 1, nota_media: 4.2, normas_comprobadas: 68, incidencias_abiertas: 0, tickets_abiertos: 0, experiencia: summarizeExperiencia(convs), actividad: { contactos: 44, conversaciones: 51, mensajes: 528, llamadas: 14 } },
  usage: { model: 'anthropic/claude-haiku-5.5', cost_usd: 0.04 },
} as unknown as VigRun

describe('informes PDF de la vigilancia', () => {
  it('acorta el nombre del proyecto y quita lo que la fuente no sabe escribir', () => {
    expect(nombreCorto(PROYECTO)).toBe('Ejemplo Jurídicos')
    expect(clean('Pidió cita → no se la dio ✅ «ñ» 5 €')).toBe('Pidió cita: no se la dio  «ñ» 5 €')
  })

  it('genera el informe del día y el semanal', async () => {
    const dia = await renderDailyPdf({ run, convs, proyecto: PROYECTO, reglas: { 'n-12': 'No garantizar el resultado de un caso.' }, tickets: [], generado: '8 dic 2026' })
    expect(dia.buffer.subarray(0, 5).toString()).toBe('%PDF-')
    expect(dia.filename).toBe('vigilancia-del-7-dic-ejemplo-juridicos.pdf')

    const semana = await renderWeeklyPdf({
      proyecto: PROYECTO,
      generado: '8 dic 2026',
      weekly: {
        id: 'w1',
        proyecto_id: 'p1',
        week_start: '2026-11-30',
        status: 'done',
        error: null,
        output: {
          estado: 'naranja',
          resumen: 'La semana fue estable, con dos promesas de resultado que hay que cortar.',
          numeros: { contactos: '210', incumplimientos: '2' },
          fallos: ['Dos veces se prometió el resultado del caso.'],
          calidad: ['Respuestas rápidas y claras.'],
          bien: ['Las citas se agendan sin errores.'],
          mejoras: [{ titulo: 'No prometer resultados', detalle: 'Añadir la norma al prompt.', impacto: 'alta', esfuerzo: 'bajo', conversaciones: ['+34600001001'], norma_propuesta: 'No garantizar el resultado.' }],
          proximos_pasos: ['Cambiar el prompt', 'Volver a revisar el lunes'],
          preguntas: preguntas(summarizeExperiencia(convs.slice(0, 12)), summarizeExperiencia(convs.slice(12))),
        },
      } as unknown as VigWeekly,
    })
    expect(semana.buffer.subarray(0, 5).toString()).toBe('%PDF-')

    // Para mirarlos a ojo: PDF_OUT=carpeta npx vitest run lib/retencion/vigilancia/pdf.test.ts
    if (process.env.PDF_OUT) {
      writeFileSync(join(process.env.PDF_OUT, 'diario.pdf'), dia.buffer)
      writeFileSync(join(process.env.PDF_OUT, 'semanal.pdf'), semana.buffer)
    }
  }, 60_000)
})
