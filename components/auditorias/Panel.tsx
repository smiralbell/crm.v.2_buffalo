import type { ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Ventana centrada en el ordenador y que sale desde abajo en el móvil. */
export default function Panel({ abierto, onCerrar, titulo, descripcion, ancho = 'sm:max-w-lg', children }: { abierto: boolean; onCerrar: () => void; titulo: string; descripcion?: string; ancho?: string; children: ReactNode }) {
  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent
        {...(descripcion ? {} : { 'aria-describedby': undefined })}
        className={`max-h-[90dvh] overflow-y-auto rounded-3xl max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none ${ancho}`}
      >
        <DialogHeader className="px-0 text-left">
          <DialogTitle className="pr-6">{titulo}</DialogTitle>
          {descripcion && <DialogDescription>{descripcion}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}
