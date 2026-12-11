import { ErrorReportes, type ReportesRepository } from '../domain/reportes.repository'
import type { ReporteVentas } from '../domain/reportes.types'
import { ESPERA_MAXIMA_REPORTE_MS, obtenerReporteVentas } from './obtener-reporte-ventas.usecase'

/** Repositorio que no responde nunca y rechaza al abortar, como fetch. */
function repoColgado(): ReportesRepository & { senales: AbortSignal[] } {
  const senales: AbortSignal[] = []
  return {
    senales,
    obtenerVentas: (senal) => {
      senales.push(senal)
      return new Promise<ReporteVentas>((_, rechazar) =>
        senal.addEventListener('abort', () => rechazar(new DOMException('abortado', 'AbortError'))),
      )
    },
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('obtenerReporteVentas', () => {
  it('a los 40 s sigue esperando; a los 60 s aborta y es tiempo_agotado', async () => {
    const repo = repoColgado()
    const promesa = obtenerReporteVentas(repo, new AbortController().signal)
    const resultado = promesa.catch((e: unknown) => e)

    await vi.advanceTimersByTimeAsync(40_000)
    expect(repo.senales[0].aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA_REPORTE_MS - 40_000)
    const error = await resultado
    expect(repo.senales[0].aborted).toBe(true)
    expect(error).toBeInstanceOf(ErrorReportes)
    expect(error instanceof ErrorReportes && error.codigo).toBe('tiempo_agotado')
  })

  it('abortado por quien llama no es tiempo_agotado', async () => {
    const repo = repoColgado()
    const control = new AbortController()
    const resultado = obtenerReporteVentas(repo, control.signal).catch((e: unknown) => e)
    control.abort()
    const error = await resultado
    expect(error).toBeInstanceOf(DOMException)
  })

  it('al responder no deja el temporizador vivo', async () => {
    const repo: ReportesRepository = { obtenerVentas: vi.fn().mockRejectedValue(new ErrorReportes('sin_permiso')) }
    await expect(obtenerReporteVentas(repo, new AbortController().signal)).rejects.toThrow(ErrorReportes)
    expect(vi.getTimerCount()).toBe(0)
  })
})
