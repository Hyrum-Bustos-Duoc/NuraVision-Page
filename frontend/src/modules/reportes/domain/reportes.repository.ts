import type { ErrorReporte, ReporteVentas } from './reportes.types'

/**
 * Por que falla pedir el reporte. Los tres primeros son los del servicio
 * (ErrorReporte); `tiempo_agotado` lo produce el front al cortar la espera.
 */
export type CodigoErrorReportes = ErrorReporte['codigo'] | 'tiempo_agotado'

const MENSAJES: Record<CodigoErrorReportes, string> = {
  sin_sesion: 'Tu sesión venció o no es válida. Vuelve a iniciar sesión para ver los reportes.',
  sin_permiso: 'Esta sección es solo para el personal del estudio.',
  datos_no_disponibles:
    'El servicio de reportes no está disponible en este momento. Intenta nuevamente en unos minutos.',
  tiempo_agotado:
    'El servicio de reportes no respondió en 60 segundos. Puede estar arrancando: intenta nuevamente.',
}

export class ErrorReportes extends Error {
  readonly codigo: CodigoErrorReportes

  constructor(codigo: CodigoErrorReportes) {
    super(MENSAJES[codigo])
    this.name = 'ErrorReportes'
    this.codigo = codigo
  }

  /** Sin permiso no cambia por volver a pedir: la base lo rechazaria igual. */
  get reintentable(): boolean {
    return this.codigo !== 'sin_permiso'
  }
}

export interface ReportesRepository {
  /**
   * Pide el reporte recalculado. Rechaza con ErrorReportes ante 401/403/503,
   * fallo de red o un cuerpo que no cumple el contrato. Si `senal` aborta,
   * rechaza con el error de aborto tal cual: quien abortó sabe por que.
   */
  obtenerVentas(senal: AbortSignal): Promise<ReporteVentas>
}
