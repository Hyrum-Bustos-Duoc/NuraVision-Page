import { supabase } from '@/shared/infrastructure/supabase/client'
import { URL_API_VISION } from '@/shared/infrastructure/api-vision'
import { ErrorReportes, type ReportesRepository } from '../domain/reportes.repository'
import type { ReporteVentas } from '../domain/reportes.types'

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

/**
 * Lo que la pantalla pinta sin defenderse: cada lista existe y cada numero que
 * se dibuja o se formatea es un numero. Un cuerpo que no lo cumple es un
 * servicio que no habla design.md 1.2 y se trata como caido, no se pinta a medias.
 */
export function esReporteVentas(d: unknown): d is ReporteVentas {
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
    if (!esReporteVentas(cuerpo)) throw new ErrorReportes('datos_no_disponibles')
    return cuerpo
  },
}
