'use client'

import { useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, GraduationCap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export type TutorialStep = { title: string; body: ReactNode }

/** Botón «Tutorial»: explica la pantalla paso a paso a quien entra por primera vez. */
export default function TutorialButton({ title, intro, steps }: { title: string; intro: string; steps: TutorialStep[] }) {
  const [open, setOpen] = useState(false)
  const [i, setI] = useState(0)
  const step = steps[i]

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 gap-1.5 rounded-xl"
        title="Tutorial: cómo funciona esta pantalla"
        onClick={() => {
          setI(0)
          setOpen(true)
        }}
      >
        <GraduationCap className="h-3.5 w-3.5" />
        <span className="hidden 2xl:inline">Tutorial</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{intro}</DialogDescription>
          </DialogHeader>

          <div className="flex gap-1.5">
            {steps.map((s, n) => (
              <button
                key={s.title}
                type="button"
                aria-label={`Paso ${n + 1}: ${s.title}`}
                onClick={() => setI(n)}
                className={cn('h-1.5 flex-1 rounded-full transition-colors', n <= i ? 'bg-gray-900' : 'bg-gray-200')}
              />
            ))}
          </div>

          <div className="min-h-[170px] space-y-2">
            <p className="text-xs font-medium text-gray-400">
              Paso {i + 1} de {steps.length}
            </p>
            <h3 className="text-base font-semibold text-gray-900">{step.title}</h3>
            <div className="space-y-2 text-sm leading-relaxed text-gray-600">{step.body}</div>
          </div>

          <div className="flex items-center justify-between">
            <Button type="button" variant="ghost" size="sm" className="rounded-xl" disabled={i === 0} onClick={() => setI((n) => n - 1)}>
              <ChevronLeft className="mr-1 h-4 w-4" />
              Anterior
            </Button>
            {i < steps.length - 1 ? (
              <Button type="button" size="sm" className="rounded-xl" onClick={() => setI((n) => n + 1)}>
                Siguiente
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <Button type="button" size="sm" className="rounded-xl" onClick={() => setOpen(false)}>
                Entendido
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
