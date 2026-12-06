import { ErrorReportes, type ReportesRepository } from '../domain/reportes.repository'
import type { ReporteVentas } from '../domain/reportes.types'

/**
 * Cuanto se espera al servicio antes de dar el error. Es largo a proposito:
 * la API vive en Render y, dormida, la primera peticion tarda decenas de
 * segundos en arrancar (design.md seccion 6). Cortar antes mostraria un error
 * a una peticion que iba a responder.
 */
export const ESPERA_MAXIMA_REPORTE_MS = 60_000

/**
 * Pide el reporte y lo corta a los 60 s con `tiempo_agotado`.
 *
 * `senal` es la de quien llama (desmontar la pantalla): si aborta ella, el
 * rechazo es el aborto, no `tiempo_agotado`. Se usa un AbortController propio
 * y no AbortSignal.any/timeout para distinguir quien abortó y por Safari < 17.4,
 * igual que pedirRecomendaciones.
 */
export async function obtenerReporteVentas(
  repo: ReportesRepository,
  senal: AbortSignal,
): Promise<ReporteVentas> {
  const control = new AbortController()
  let agotado = false
  const abortar = () => control.abort()
  if (senal.aborted) control.abort()
  senal.addEventListener('abort', abortar, { once: true })
  const reloj = setTimeout(() => {
    agotado = true
    control.abort()
  }, ESPERA_MAXIMA_REPORTE_MS)

  try {
    return await repo.obtenerVentas(control.signal)
  } catch (error) {
    if (agotado && !senal.aborted) throw new ErrorReportes('tiempo_agotado')
    throw error
  } finally {
    clearTimeout(reloj)
    senal.removeEventListener('abort', abortar)
  }
}
