import type { ReporteVentas } from '../domain/reportes.types'
import { ErrorReportes } from '../domain/reportes.repository'
import { esReporteVentas, reportesRepository } from './reportes.api'

const sesion = vi.hoisted(() => ({ token: 'jwt-de-prueba' as string | null }))

vi.mock('@/shared/infrastructure/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: () =>
        Promise.resolve({ data: { session: sesion.token ? { access_token: sesion.token } : null } }),
    },
  },
}))

const REPORTE: ReporteVentas = {
  generado_en: '2026-12-05T10:30:00-03:00',
  ultimo_mes_cerrado: '2026-11',
  fiabilidad: { nivel: 'baja', motivos: ['historia_real_corta'], meses_reales: 3, meses_sinteticos: 0 },
  historico: [{ mes: '2026-11', monto_real: 1000, monto_sintetico: 0, monto_modelo: 1000 }],
  pronostico: [{ mes: '2026-12', monto: 1100, monto_min: 900, monto_max: 1300 }],
  mejores_meses: [],
  peores_meses: [],
  por_item: [{ tipo: 'producto', item_id: null, nombre: 'Esmalte', unidades: 2, monto: 1000 }],
  a_reponer: [],
}

function responder(estado: number, cuerpo: unknown) {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status: estado }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

async function codigoDelError(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa
  } catch (error) {
    if (error instanceof ErrorReportes) return error.codigo
    throw error
  }
  throw new Error('se esperaba un error y no hubo ninguno')
}

const senal = () => new AbortController().signal

beforeEach(() => {
  sesion.token = 'jwt-de-prueba'
})
afterEach(() => vi.unstubAllGlobals())

describe('reportesRepository.obtenerVentas', () => {
  it('pide GET /reportes/ventas con el JWT de la sesion y devuelve el reporte', async () => {
    const fetch = responder(200, REPORTE)
    expect(await reportesRepository.obtenerVentas(senal())).toEqual(REPORTE)
    const [url, opciones] = fetch.mock.calls[0]
    expect(String(url)).toMatch(/\/reportes\/ventas$/)
    expect(opciones.headers).toEqual({ Authorization: 'Bearer jwt-de-prueba' })
    expect(opciones.method).toBeUndefined()
  })

  it('sin sesion no sale a la red: sin_sesion', async () => {
    sesion.token = null
    const fetch = responder(200, REPORTE)
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('sin_sesion')
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    [401, 'sin_sesion'],
    [403, 'sin_permiso'],
    [503, 'datos_no_disponibles'],
    [502, 'datos_no_disponibles'],
  ])('HTTP %i es %s', async (estado, codigo) => {
    responder(estado, { codigo: 'x', detalle: 'y' })
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe(codigo)
  })

  it('un fallo de red es datos_no_disponibles', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('datos_no_disponibles')
  })

  it('abortada por quien llama propaga el aborto, no un ErrorReportes', async () => {
    const control = new AbortController()
    control.abort()
    const aborto = new DOMException('abortado', 'AbortError')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(aborto))
    await expect(reportesRepository.obtenerVentas(control.signal)).rejects.toBe(aborto)
  })

  it('un 200 que no es JSON es datos_no_disponibles', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 200 })))
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('datos_no_disponibles')
  })

  it('un 200 fuera de contrato es datos_no_disponibles', async () => {
    responder(200, { ...REPORTE, historico: null })
    expect(await codigoDelError(reportesRepository.obtenerVentas(senal()))).toBe('datos_no_disponibles')
  })
})

describe('esReporteVentas', () => {
  it('acepta el contrato', () => expect(esReporteVentas(REPORTE)).toBe(true))

  it.each([
    ['null', null],
    ['motivo desconocido', { ...REPORTE, fiabilidad: { ...REPORTE.fiabilidad, motivos: ['otro'] } }],
    ['nivel desconocido', { ...REPORTE, fiabilidad: { ...REPORTE.fiabilidad, nivel: 'alta' } }],
    ['monto en texto', { ...REPORTE, historico: [{ ...REPORTE.historico[0], monto_modelo: '1000' }] }],
    ['pronostico sin monto_max', { ...REPORTE, pronostico: [{ mes: '2026-12', monto: 1, monto_min: 0 }] }],
    ['tipo de item desconocido', { ...REPORTE, por_item: [{ ...REPORTE.por_item[0], tipo: 'combo' }] }],
    ['item sin item_id', { ...REPORTE, por_item: [{ tipo: 'producto', nombre: 'Esmalte', unidades: 2, monto: 1000 }] }],
    ['a_reponer ausente', { ...REPORTE, a_reponer: undefined }],
  ])('rechaza %s', (_, cuerpo) => expect(esReporteVentas(cuerpo)).toBe(false))
})
