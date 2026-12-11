import { useState } from 'react'
import { Check, ClipboardCopy, Download, Loader2 } from 'lucide-react'
import { readJson } from './http'

type Ambito = 'cerebro' | 'normas' | 'cambios' | 'vigilancia' | 'examen'

/** Copia (o descarga) el registro detallado de una ejecución, para enseñárselo a quien lo vaya a revisar. */
export default function CopiarRegistro({ proyectoId, ambito, ejecucion, etiqueta = 'Copiar registro' }: { proyectoId: string; ambito: Ambito; ejecucion?: string | number | null; etiqueta?: string }) {
  const [ocupado, setOcupado] = useState(false)
  const [hecho, setHecho] = useState('')
  const [error, setError] = useState('')

  const traer = async (): Promise<string> => {
    const q = new URLSearchParams({ ambito, ...(ejecucion ? { ejecucion: String(ejecucion) } : {}) })
    const r = await fetch(`/api/retencion/proyectos/${proyectoId}/registro?${q}`)
    const d = await readJson<any>(r)
    if (!r.ok) throw new Error(d?.error || 'No se pudo leer el registro.')
    return d.texto as string
  }

  const descargar = (texto: string) => {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `registro-${ambito}-${new Date().toISOString().slice(0, 10)}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  const hacer = async (modo: 'copiar' | 'descargar') => {
    setOcupado(true)
    setError('')
    setHecho('')
    try {
      const texto = await traer()
      if (modo === 'copiar') {
        try {
          await navigator.clipboard.writeText(texto)
          setHecho('Copiado')
        } catch {
          // Si el navegador no deja copiar, se baja como archivo
          descargar(texto)
          setHecho('Descargado')
        }
      } else descargar(texto)
      setTimeout(() => setHecho(''), 2500)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el registro.')
    } finally {
      setOcupado(false)
    }
  }

  const boton = 'inline-flex h-8 items-center justify-center gap-1.5 rounded-full bg-white text-xs font-medium text-gray-700 ring-1 ring-black/10 transition hover:bg-gray-50 disabled:opacity-50'

  return (
    <span className="flex shrink-0 flex-wrap items-center gap-1.5">
      <button type="button" disabled={ocupado} onClick={() => void hacer('copiar')} className={`${boton} px-3`}>
        {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : hecho ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
        {hecho || etiqueta}
      </button>
      <button type="button" disabled={ocupado} onClick={() => void hacer('descargar')} className={`${boton} w-8`} aria-label="Descargar el registro" title="Descargar el registro">
        <Download className="h-3.5 w-3.5" />
      </button>
      {error && <span className="text-xs text-amber-700">{error}</span>}
    </span>
  )
}
