import { useEffect, useState } from 'react'
import { ErrorReportes, obtenerReporteVentas, type ReporteVentas } from '../application'
import { reportesRepository } from '../infrastructure/reportes.api'

interface EstadoReporte {
  /**
   * El ultimo reporte recibido. Mientras se actualiza sigue siendo el anterior
   * (no se vacia la pantalla); tras un error es null.
   */
  reporte: ReporteVentas | null
  cargando: boolean
  error: ErrorReportes | null
  /** Pide el reporte otra vez: el servicio lo recalcula entero. */
  actualizar: () => void
}

/**
 * Reporte de ventas del panel. Mismo esquema que useIndicadores: cada
 * `intento` es una peticion, y "cargando" se deriva comparando el intento en
 * curso con el del ultimo resultado guardado.
 *
 * El efecto sincroniza con la API de reportes; al desmontar o al pedir otra
 * vez aborta la peticion anterior para que su respuesta no pise a la nueva.
 */
export function useReporteVentas(): EstadoReporte {
  const [intento, setIntento] = useState(0)
  const [resultado, setResultado] = useState<{
    intento: number
    reporte: ReporteVentas | null
    error: ErrorReportes | null
  }>({ intento: -1, reporte: null, error: null })

  useEffect(() => {
    const control = new AbortController()
    obtenerReporteVentas(reportesRepository, control.signal)
      .then((reporte) => {
        if (!control.signal.aborted) setResultado({ intento, reporte, error: null })
      })
      .catch((e: unknown) => {
        if (control.signal.aborted) return
        const error = e instanceof ErrorReportes ? e : new ErrorReportes('datos_no_disponibles')
        setResultado({ intento, reporte: null, error })
      })
    return () => control.abort()
  }, [intento])

  const cargando = resultado.intento !== intento

  return {
    reporte: resultado.reporte,
    cargando,
    error: cargando ? null : resultado.error,
    // Con una peticion en curso no se lanza otra (design.md 2.4).
    actualizar: () => {
      if (!cargando) setIntento((n) => n + 1)
    },
  }
}
