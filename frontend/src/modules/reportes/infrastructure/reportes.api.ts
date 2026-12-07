import { supabase } from '@/shared/infrastructure/supabase/client'
import { URL_API_VISION } from '@/shared/infrastructure/api-vision'
import { ErrorReportes, type ReportesRepository } from '../domain/reportes.repository'
import type { ComparacionModelos, ComparacionRecibida, IdModelo, ReporteVentas } from '../domain/reportes.types'

type Objeto = Record<string, unknown>

function esObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
}

function sonNumeros(o: Objeto, claves: readonly string[]): boolean {
  return claves.every((c) => typeof o[c] === 'number' && Number.isFinite(o[c]))
}

function listaDe(valor: unknown, claves: readonly string[], extra: (o: Objeto) => boolean = () => true): boolean {
  return Array.isArray(valor) && valor.every((e) => esObjeto(e) && sonNumeros(e, claves) && extra(e))
}

const MOTIVOS: readonly unknown[] = [
  'historia_insuficiente',
  'sin_estacionalidad',
  'historia_real_corta',
  'usa_datos_sinteticos',
]

/** El reporte tal como llega, sin `comparacion`: ese campo se valida aparte. */
type CuerpoReporte = Omit<ReporteVentas, 'comparacion'>

/**
 * Lo que la pantalla pinta sin defenderse: cada lista existe y cada numero que
 * se dibuja o se formatea es un numero. Un cuerpo que no lo cumple es un
 * servicio que no habla design.md 1.2 y se trata como caido, no se pinta a medias.
 * No mira `comparacion`: un fallo ahi no debe tumbar el resto (leerComparacion).
 */
export function esReporteVentas(d: unknown): d is CuerpoReporte {
  if (!esObjeto(d) || typeof d.generado_en !== 'string' || Number.isNaN(Date.parse(d.generado_en)) || typeof d.ultimo_mes_cerrado !== 'string') return false
  const f = d.fiabilidad
  if (!esObjeto(f) || (f.nivel !== 'baja' && f.nivel !== 'normal')) return false
  if (!Array.isArray(f.motivos) || !f.motivos.every((m) => MOTIVOS.includes(m))) return false
  if (!sonNumeros(f, ['meses_reales', 'meses_sinteticos'])) return false
  const conMes = (o: Objeto) => typeof o.mes === 'string'
  const conNombre = (o: Objeto) => typeof o.nombre === 'string'
  // La tabla distingue el producto borrado con `item_id === null`: un campo
  // ausente no es null y lo pintaria como item vigente.
  const conItemId = (o: Objeto) => o.item_id === null || (typeof o.item_id === 'number' && Number.isFinite(o.item_id))
  const esTipo = (o: Objeto) => o.tipo === 'servicio' || o.tipo === 'producto'
  return (
    listaDe(d.historico, ['monto_real', 'monto_sintetico', 'monto_modelo'], conMes) &&
    listaDe(d.pronostico, ['monto', 'monto_min', 'monto_max'], conMes) &&
    listaDe(d.mejores_meses, ['mes', 'indice']) &&
    listaDe(d.peores_meses, ['mes', 'indice']) &&
    listaDe(d.por_item, ['unidades', 'monto'], (o) => conNombre(o) && esTipo(o) && conItemId(o)) &&
    listaDe(d.a_reponer, ['producto_id', 'stock', 'demanda_prevista', 'faltante'], conNombre)
  )
}

/** Orden fijo de design.md 1.3: la tabla del panel lo respeta tal cual. */
const ORDEN_MODELOS: readonly IdModelo[] = ['naive_estacional', 'estadistico', 'lstm', 'tcn']
const IDS_MODELO: readonly unknown[] = ORDEN_MODELOS
const MOTIVOS_MODELO: readonly unknown[] = [
  'historia_insuficiente',
  'sin_resultados',
  'lectura_fallida',
  'obsoleto',
  'artefacto_invalido',
  'valores_invalidos',
]

const numeroONulo = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))

function esModelo(m: unknown, id: IdModelo): boolean {
  if (!esObjeto(m) || m.id !== id) return false
  const tipoEsperado = id === 'lstm' || id === 'tcn' ? 'neuronal' : 'linea_base'
  if (m.tipo !== tipoEsperado) return false
  if (!listaDe(m.pronostico, ['monto', 'monto_min', 'monto_max'], (o) => typeof o.mes === 'string')) return false
  if (!numeroONulo(m.mae) || !numeroONulo(m.mape)) return false
  if (m.estado === 'ok') return m.motivo === null
  // Sin resultado no hay nada que pintar: la tabla y el grafico confian en esto.
  return (
    (m.estado === 'degradado' || m.estado === 'no_disponible') &&
    MOTIVOS_MODELO.includes(m.motivo) &&
    m.mae === null &&
    m.mape === null &&
    Array.isArray(m.pronostico) &&
    m.pronostico.length === 0
  )
}

function esVentana(v: unknown): boolean {
  if (v === null) return true
  return (
    esObjeto(v) &&
    typeof v.primer_origen === 'string' &&
    typeof v.ultimo_origen === 'string' &&
    v.horizonte_meses === 6 &&
    sonNumeros(v, ['puntos'])
  )
}

function esComparacion(c: unknown): c is ComparacionModelos {
  if (!esObjeto(c)) return false
  if (!IDS_MODELO.includes(c.modelo_ganador)) return false
  if (c.criterio !== 'menor_mae' && c.criterio !== 'sin_comparacion') return false
  // El panel formatea la fecha: una que no parsea romperia Intl al pintar.
  if (c.entrenado_en !== null && (typeof c.entrenado_en !== 'string' || Number.isNaN(Date.parse(c.entrenado_en)))) return false
  if (!numeroONulo(c.semilla) || (c.version !== null && typeof c.version !== 'string')) return false
  if (!esVentana(c.ventana_backtest)) return false
  const { modelos } = c
  return Array.isArray(modelos) && modelos.length === 4 && ORDEN_MODELOS.every((id, i) => esModelo(modelos[i], id))
}

/**
 * `comparacion` llega de un entrenamiento fuera de linea y la API puede no
 * enviarlo aun: por eso no forma parte de esReporteVentas. Sin la clave es
 * 'ausente' (el panel sigue como antes); presente pero fuera de contrato
 * (null incluido) es 'invalida' y solo ese bloque muestra el error.
 */
export function leerComparacion(valor: unknown): ComparacionRecibida {
  if (valor === undefined) return { estado: 'ausente' }
  return esComparacion(valor) ? { estado: 'valida', datos: valor } : { estado: 'invalida' }
}

/**
 * El codigo sale del estado HTTP y no del cuerpo: un 502 del proxy de Render o
 * una pagina HTML no traen {codigo, detalle}, y el estado basta para decidir
 * que decirle al personal (design.md 1.2).
 */
function codigoDelEstado(estado: number): ErrorReportes {
  if (estado === 401) return new ErrorReportes('sin_sesion')
  if (estado === 403) return new ErrorReportes('sin_permiso')
  return new ErrorReportes('datos_no_disponibles')
}

export const reportesRepository: ReportesRepository = {
  async obtenerVentas(senal) {
    // La API reenvia este JWT a Supabase: sin el, la base no sabe si es personal.
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) throw new ErrorReportes('sin_sesion')

    let respuesta: Response
    try {
      respuesta = await fetch(`${URL_API_VISION}/reportes/ventas`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: senal,
      })
    } catch (error) {
      if (senal.aborted) throw error
      // Sin conexion, servicio apagado o CORS: para el personal es lo mismo.
      throw new ErrorReportes('datos_no_disponibles')
    }

    if (!respuesta.ok) throw codigoDelEstado(respuesta.status)

    let cuerpo: unknown
    try {
      cuerpo = await respuesta.json()
    } catch (error) {
      if (senal.aborted) throw error
      throw new ErrorReportes('datos_no_disponibles')
    }
    const comparacion = esObjeto(cuerpo) ? cuerpo.comparacion : undefined
    if (!esReporteVentas(cuerpo)) throw new ErrorReportes('datos_no_disponibles')
    // El spread trae la `comparacion` cruda; la de abajo la reemplaza ya validada.
    return { ...cuerpo, comparacion: leerComparacion(comparacion) }
  },
}
