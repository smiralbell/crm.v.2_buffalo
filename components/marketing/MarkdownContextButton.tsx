'use client'

import { useState } from 'react'
import { Check, Copy, Download, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Botón «Contexto en Markdown»: enseña el texto, lo copia o lo descarga como .md. */
export default function MarkdownContextButton({
  build,
  filename,
  title = 'Contexto en Markdown',
  disabled,
}: {
  /** Se llama al abrir, para que el texto salga con los datos de ese momento. */
  build: () => string
  filename: string
  title?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 gap-1.5 rounded-xl"
        title="Sacar todo en Markdown para pegarlo en Claude"
        disabled={disabled}
        onClick={() => {
          setText(build())
          setCopied(false)
          setOpen(true)
        }}
      >
        <FileText className="h-3.5 w-3.5" />
        <span className="hidden 2xl:inline">Markdown</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl rounded-2xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              Todo lo que se ve en esta pantalla, en texto, para pegarlo en Claude y pedirle un análisis. No lleva emails ni teléfonos.
            </DialogDescription>
          </DialogHeader>
          <pre className="max-h-[55dvh] overflow-auto whitespace-pre-wrap rounded-xl border border-gray-100 bg-gray-50 p-4 font-mono text-[11px] leading-relaxed text-gray-700">
            {text}
          </pre>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={download}>
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Descargar .md
            </Button>
            <Button type="button" size="sm" className="rounded-xl" onClick={() => void copy()}>
              {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
              {copied ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
