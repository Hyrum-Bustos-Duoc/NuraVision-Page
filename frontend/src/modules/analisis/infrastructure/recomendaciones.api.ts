import type { Forma } from '../domain/analisis.types'
import { ErrorRecomendaciones, resolverRecomendaciones, type Recomendaciones } from '../domain/recomendaciones'
import { URL_API_VISION } from '@/shared/infrastructure/api-vision'

/** Pasado este tiempo la peticion se aborta y cuenta como error de red (design.md). */
export const TIEMPO_ESPERA_RECOMENDACIONES_MS = 10_000

/**
 * Pide las recomendaciones de diseno. `forma` es la de formaReconocida(): null = sin
 * forma, y entonces no se envia el parametro. Nunca se envia imagen ni otro dato.
 *
 * Rechaza con ErrorRecomendaciones ante un no 2xx, un fallo de red o los 10 s
 * agotados (tambien leyendo el cuerpo). `cancelado` es true solo si abortó `senal`.
 * Un 200 que no es JSON no es error: resolverRecomendaciones lo da como sin_datos.
 *
 * El tiempo de espera usa su propio AbortController y no AbortSignal.any/timeout:
 * así se distingue quien abortó y funciona en Safari anteriores a 17.4.
 */
export async function pedirRecomendaciones(forma: Forma | null, senal?: AbortSignal): Promise<Recomendaciones> {
  const url = new URL(`${URL_API_VISION}/recomendaciones/diseno`)
  if (forma !== null) url.searchParams.set('forma', forma)

  const control = new AbortController()
  const abortar = () => control.abort()
  if (senal?.aborted) control.abort()
  senal?.addEventListener('abort', abortar, { once: true })
  const reloj = setTimeout(abortar, TIEMPO_ESPERA_RECOMENDACIONES_MS)
  try {
    const respuesta = await fetch(url, { signal: control.signal })
    if (!respuesta.ok) throw new ErrorRecomendaciones(false)
    let cuerpo: unknown
    try {
      cuerpo = await respuesta.json()
    } catch (error) {
      // Abortar mientras llega el cuerpo es un error; un cuerpo que no es JSON, no.
      if (control.signal.aborted) throw error
    }
    return resolverRecomendaciones(cuerpo)
  } catch (error) {
    if (error instanceof ErrorRecomendaciones) throw error
    throw new ErrorRecomendaciones(senal?.aborted ?? false)
  } finally {
    clearTimeout(reloj)
    senal?.removeEventListener('abort', abortar)
  }
}
