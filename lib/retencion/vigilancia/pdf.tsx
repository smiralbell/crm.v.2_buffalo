import React from 'react'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { pdf } from '@react-pdf/renderer'
import { DailyReport, nombreCorto, WeeklyReport, type DailyData, type WeeklyData } from '@/components/retencion/VigilanciaPDF'

export type PdfFile = { buffer: Buffer; filename: string; title: string; proyecto: string }

const logoCache = new Map<string, string | undefined>()

async function logo(file: string): Promise<string | undefined> {
  if (!logoCache.has(file)) {
    const buf = await readFile(join(process.cwd(), 'public', 'buffalo-docs', 'assets', file)).catch(() => null)
    logoCache.set(file, buf ? `data:image/png;base64,${buf.toString('base64')}` : undefined)
  }
  return logoCache.get(file)
}

const slug = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60) || 'informe'

const corta = (dayIso: string) => new Date(`${dayIso}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

async function build(doc: React.ReactElement, title: string, proyecto: string): Promise<PdfFile> {
  const blob = await pdf(doc as Parameters<typeof pdf>[0]).toBlob()
  return { buffer: Buffer.from(await blob.arrayBuffer()), filename: `${slug(title)}-${slug(nombreCorto(proyecto))}.pdf`, title, proyecto: nombreCorto(proyecto) }
}

export async function renderDailyPdf(data: DailyData): Promise<PdfFile> {
  const logos = { logoHeader: await logo('logo1-trim.png'), logoCover: await logo('logo2-trim.png') }
  return build(<DailyReport {...data} {...logos} />, `Vigilancia del ${corta(data.run.day)}`, data.proyecto)
}

export async function renderWeeklyPdf(data: WeeklyData): Promise<PdfFile> {
  const logos = { logoHeader: await logo('logo1-trim.png'), logoCover: await logo('logo2-trim.png') }
  return build(<WeeklyReport {...data} {...logos} />, `Informe semanal · ${corta(data.weekly.week_start)}`, data.proyecto)
}
