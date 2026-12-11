// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { ErrorReportes } from '../domain/reportes.repository'
import type { ReporteVentas } from '../domain/reportes.types'
import { PanelVentas } from './PanelVentas'

/** Pagina de Reportes con el cliente HTTP reemplazado por un doble. */

const dobles = vi.hoisted(() => ({ obtenerVentas: vi.fn<(senal: AbortSignal) => Promise<ReporteVentas>>() }))

vi.mock('../infrastructure/reportes.api', () => ({
  reportesRepository: { obtenerVentas: dobles.obtenerVentas },
}))

function reporte(cambios: Partial<ReporteVentas> = {}): ReporteVentas {
  return {
    generado_en: '2026-12-05T10:30:00-03:00',
    ultimo_mes_cerrado: '2026-11',
    fiabilidad: {
      nivel: 'baja',
      motivos: ['historia_real_corta', 'usa_datos_sinteticos'],
      meses_reales: 3,
      meses_sinteticos: 2,
    },
    historico: [
      { mes: '2026-10', monto_real: 0, monto_sintetico: 2_000_000, monto_modelo: 2_000_000 },
      { mes: '2026-11', monto_real: 1_000_000, monto_sintetico: 2_300_000, monto_modelo: 1_300_000 },
    ],
    pronostico: [{ mes: '2026-12', monto: 1_500_000, monto_min: 1_200_000, monto_max: 1_800_000 }],
    mejores_meses: [
      { mes: 12, indice: 1.4 },
      { mes: 5, indice: 1.2 },
      { mes: 11, indice: 1.05 },
    ],
    peores_meses: [
      { mes: 2, indice: 0.8 },
      { mes: 7, indice: 0.85 },
      { mes: 3, indice: 0.9 },
    ],
    por_item: [{ tipo: 'servicio', item_id: 7, nombre: 'Manicure permanente', unidades: 41, monto: 615_000 }],
    a_reponer: [{ producto_id: 3, nombre: 'Aceite de cutícula', stock: 3, demanda_prevista: 10, faltante: 7 }],
    comparacion: { estado: 'ausente' },
    ...cambios,
  }
}

/** Promesa que se resuelve a mano y rechaza al abortar, como fetch. */
function pendiente() {
  let resolver: (r: ReporteVentas) => void = () => {}
  dobles.obtenerVentas.mockImplementationOnce(
    (senal) =>
      new Promise<ReporteVentas>((ok, mal) => {
        resolver = ok
        senal.addEventListener('abort', () => mal(new DOMException('abortado', 'AbortError')))
      }),
  )
  return (r: ReporteVentas) => act(async () => resolver(r))
}

const actualizar = () => screen.getByRole('button', { name: 'Actualizar' })

beforeEach(() => {
  dobles.obtenerVentas.mockReset()
})

describe('PanelVentas', () => {
  it('muestra cargando y luego el reporte con todas sus secciones', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    expect(screen.getByText('Calculando el reporte…')).toBeInTheDocument()
    expect(screen.getByText(/puede tardar hasta un minuto/)).toBeInTheDocument()
    expect(actualizar()).toBeDisabled()

    await responder(reporte())
    expect(screen.queryByText('Calculando el reporte…')).not.toBeInTheDocument()
    expect(screen.getByText(/Generado el 5 de diciembre de 2026/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Ventas mensuales y pronóstico/ })).toBeInTheDocument()
    expect(screen.getByText('Manicure permanente')).toBeInTheDocument()
    expect(screen.getByText('Aceite de cutícula')).toBeInTheDocument()
    expect(screen.getByText('Dic')).toBeInTheDocument()
    expect(screen.getByText('+40 % vs. un mes promedio')).toBeInTheDocument()
    expect(screen.getByText('−20 % vs. un mes promedio')).toBeInTheDocument()
    expect(actualizar()).toBeEnabled()
  })

  it('cifras de cabecera: último mes vs. promedio, 12 meses, mejor mes y el previsto con su rango', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(reporte())
    // Misma serie que las barras (monto_modelo): noviembre 1,3 M frente a octubre 2 M.
    const tarjeta = (rotulo: string) => screen.getByText(rotulo).closest('div')?.parentElement ?? document.body
    expect(tarjeta('Ventas Noviembre 2026')).toHaveTextContent('$1.300.000−35 % vs. el promedio de los 12 meses previos')
    expect(tarjeta('Últimos 12 meses')).toHaveTextContent('$3.300.000Suma de 2 meses cerrados')
    expect(tarjeta('Mejor mes del histórico')).toHaveTextContent('$2.000.000Octubre 2026')
    expect(tarjeta('Previsto Diciembre 2026')).toHaveTextContent('$1.500.000Entre $1.200.000 y $1.800.000')
    expect(screen.getByText(/Estas cifras incluyen datos de demostración/)).toBeInTheDocument()
  })

  it('sin pronóstico la tarjeta del próximo mes no inventa una cifra', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(reporte({ pronostico: [] }))
    const tarjeta = screen.getByText('Próximo mes').closest('div')?.parentElement ?? document.body
    expect(tarjeta).toHaveTextContent('—Hace falta más historia para estimarlo')
  })

  it('con meses sinteticos muestra la leyenda «Datos de demostración» y la tabla separa real y demostración', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(reporte())
    expect(screen.getByText('Datos de demostración')).toBeInTheDocument()
    const fila = screen.getByRole('rowheader', { name: 'Nov 26' }).closest('tr')
    expect(fila).not.toBeNull()
    const celdas = within(fila ?? document.body).getAllByRole('cell')
    expect(celdas.map((c) => c.textContent)).toEqual(['$1.000.000', '$2.300.000', '$1.300.000', '—'])
  })

  it('sin meses sinteticos no muestra la leyenda de demostración', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(
      reporte({
        fiabilidad: { nivel: 'normal', motivos: [], meses_reales: 24, meses_sinteticos: 0 },
        historico: [{ mes: '2026-11', monto_real: 900, monto_sintetico: 0, monto_modelo: 900 }],
      }),
    )
    expect(screen.queryByText('Datos de demostración')).not.toBeInTheDocument()
    expect(screen.queryByText(/Fiabilidad baja/)).not.toBeInTheDocument()
  })

  it('fiabilidad baja: aviso con los motivos y cuanto es sintetico', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(reporte())
    expect(screen.getByText(/Fiabilidad baja/)).toBeInTheDocument()
    expect(screen.getByText(/Solo hay 3 meses con ventas reales/)).toBeInTheDocument()
    expect(screen.getByText(/2 de los 2 meses del histórico incluyen datos de demostración/)).toBeInTheDocument()
  })

  it('Actualizar hace exactamente una peticion nueva, se deshabilita y cambia la hora', async () => {
    const primera = pendiente()
    render(<PanelVentas />)
    await primera(reporte())
    expect(dobles.obtenerVentas).toHaveBeenCalledTimes(1)

    const segunda = pendiente()
    fireEvent.click(actualizar())
    expect(actualizar()).toBeDisabled()
    fireEvent.click(actualizar())
    expect(dobles.obtenerVentas).toHaveBeenCalledTimes(2)
    // El reporte anterior sigue a la vista mientras llega el nuevo.
    expect(screen.getByText('Manicure permanente')).toBeInTheDocument()
    expect(screen.getByText('Actualizando el reporte…')).toBeInTheDocument()

    await segunda(reporte({ generado_en: '2026-12-05T11:45:00-03:00' }))
    expect(dobles.obtenerVentas).toHaveBeenCalledTimes(2)
    expect(actualizar()).toBeEnabled()
    expect(screen.getByText(/Generado el 5 de diciembre de 2026.*11:45/)).toBeInTheDocument()
  })

  it('503: mensaje y Reintentar, que vuelve a pedir', async () => {
    dobles.obtenerVentas.mockRejectedValueOnce(new ErrorReportes('datos_no_disponibles'))
    render(<PanelVentas />)
    expect(await screen.findByText('No se pudo cargar el reporte')).toBeInTheDocument()
    expect(screen.getByText(/no está disponible en este momento/)).toBeInTheDocument()

    const responder = pendiente()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(dobles.obtenerVentas).toHaveBeenCalledTimes(2)
    await responder(reporte())
    expect(screen.queryByText('No se pudo cargar el reporte')).not.toBeInTheDocument()
  })

  it('un error que no es ErrorReportes tambien termina en error con reintento', async () => {
    dobles.obtenerVentas.mockRejectedValueOnce(new Error('boom'))
    render(<PanelVentas />)
    expect(await screen.findByText('No se pudo cargar el reporte')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('401: pide volver a iniciar sesión', async () => {
    dobles.obtenerVentas.mockRejectedValueOnce(new ErrorReportes('sin_sesion'))
    render(<PanelVentas />)
    expect(await screen.findByText('Tu sesión no es válida')).toBeInTheDocument()
    expect(screen.getByText(/Vuelve a iniciar sesión/)).toBeInTheDocument()
  })

  it('403: solo para el personal, sin Reintentar', async () => {
    dobles.obtenerVentas.mockRejectedValueOnce(new ErrorReportes('sin_permiso'))
    render(<PanelVentas />)
    expect(await screen.findByText('Sección solo para el personal')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })

  it('nada que reponer: estado vacio explicito', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(reporte({ a_reponer: [] }))
    expect(screen.getByText('Productos a reponer')).toBeInTheDocument()
    expect(screen.getByText('Nada que reponer')).toBeInTheDocument()
  })

  it('sin ventas: estado vacio', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(
      reporte({ historico: [{ mes: '2026-11', monto_real: 0, monto_sintetico: 0, monto_modelo: 0 }], por_item: [] }),
    )
    expect(screen.getByText('Aún no hay ventas registradas')).toBeInTheDocument()
  })

  it('historia corta: sin pronostico ni mejores meses, con su explicacion', async () => {
    const responder = pendiente()
    render(<PanelVentas />)
    await responder(reporte({ pronostico: [], mejores_meses: [], peores_meses: [] }))
    expect(screen.getByText(/Sin pronóstico/)).toBeInTheDocument()
    expect(screen.getAllByText(/al menos 24 meses de historia/)).toHaveLength(2)
  })

  describe('tiempos de la API', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
    afterEach(() => vi.useRealTimers())

    it('respuesta a los 40 s: sigue cargando sin error y luego pinta el reporte', async () => {
      const responder = pendiente()
      render(<PanelVentas />)
      await act(() => vi.advanceTimersByTimeAsync(40_000))
      expect(screen.getByText('Calculando el reporte…')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
      await responder(reporte())
      expect(screen.getByText('Manicure permanente')).toBeInTheDocument()
    })

    it('sin respuesta en 60 s: cancela la peticion y muestra el error con reintento', async () => {
      pendiente()
      render(<PanelVentas />)
      const senal = dobles.obtenerVentas.mock.calls[0][0]
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(senal.aborted).toBe(true)
      expect(screen.getByText('El reporte tardó demasiado')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    })
  })
})
