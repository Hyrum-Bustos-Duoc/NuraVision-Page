// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ErrorReportes } from '../domain/reportes.repository'
import type { ReporteVentas } from '../domain/reportes.types'
import { esReporteVentas } from '../infrastructure/reportes.api'
import AdminReportes from './AdminReportes'

/**
 * QA 5.1 (2026-12-06): ramas que AdminReportes.test.tsx no toca.
 * Fallo al ACTUALIZAR con un reporte ya pintado, y un generado_en que pasa el
 * guard de contrato pero no es una fecha.
 */

const dobles = vi.hoisted(() => ({ obtenerVentas: vi.fn<(senal: AbortSignal) => Promise<ReporteVentas>>() }))

vi.mock('../infrastructure/reportes.api', async (original) => ({
  ...(await original<typeof import('../infrastructure/reportes.api')>()),
  reportesRepository: { obtenerVentas: dobles.obtenerVentas },
}))

const REPORTE: ReporteVentas = {
  generado_en: '2026-12-05T10:30:00-03:00',
  ultimo_mes_cerrado: '2026-11',
  fiabilidad: { nivel: 'normal', motivos: [], meses_reales: 24, meses_sinteticos: 0 },
  historico: [{ mes: '2026-11', monto_real: 1_000_000, monto_sintetico: 0, monto_modelo: 1_000_000 }],
  pronostico: [],
  mejores_meses: [],
  peores_meses: [],
  por_item: [{ tipo: 'servicio', item_id: 7, nombre: 'Manicure permanente', unidades: 41, monto: 615_000 }],
  a_reponer: [],
  comparacion: { estado: 'ausente' },
}

beforeEach(() => dobles.obtenerVentas.mockReset())

describe('AdminReportes (QA)', () => {
  it('Actualizar que falla con 503 tras un reporte pintado: error con Reintentar, no pantalla en blanco', async () => {
    dobles.obtenerVentas.mockResolvedValueOnce(REPORTE)
    render(<AdminReportes />)
    expect(await screen.findByText('Manicure permanente')).toBeInTheDocument()

    dobles.obtenerVentas.mockRejectedValueOnce(new ErrorReportes('datos_no_disponibles'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Actualizar' })))
    expect(await screen.findByText('No se pudo cargar el reporte')).toBeInTheDocument()

    dobles.obtenerVentas.mockResolvedValueOnce(REPORTE)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })))
    expect(await screen.findByText('Manicure permanente')).toBeInTheDocument()
    expect(dobles.obtenerVentas).toHaveBeenCalledTimes(3)
  })

  it('Actualizar que termina en 403 tras un reporte pintado: sin Reintentar', async () => {
    dobles.obtenerVentas.mockResolvedValueOnce(REPORTE)
    render(<AdminReportes />)
    await screen.findByText('Manicure permanente')

    dobles.obtenerVentas.mockRejectedValueOnce(new ErrorReportes('sin_permiso'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Actualizar' })))
    expect(await screen.findByText('Sección solo para el personal')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
    expect(screen.queryByText('Manicure permanente')).not.toBeInTheDocument()
  })

  // Antes (QA 5.1) un generado_en invalido rompia FECHA_HORA.format y dejaba la pantalla en blanco.
  it('el guard rechaza un generado_en que no es fecha', () => {
    expect(esReporteVentas({ ...REPORTE, generado_en: 'no-es-fecha' })).toBe(false)
  })
})
