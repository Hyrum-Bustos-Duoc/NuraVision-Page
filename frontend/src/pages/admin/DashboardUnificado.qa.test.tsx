// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import type { Indicadores, RangoFechas } from '@/modules/admin/application'
import type { ReporteVentas } from '@/modules/reportes/domain/reportes.types'
import { PanelVentas } from '@/modules/reportes/ui/PanelVentas'
import { rutaTrasIniciarSesion } from '@/modules/auth/ui/ruta-inicial'
import { SeccionAnalitica } from './SeccionAnalitica'

/** QA del Dashboard unificado: bordes numericos que no deben llegar a pantalla como NaN/Infinity. */

const dobles = vi.hoisted(() => ({
  obtener: vi.fn<(rango: RangoFechas) => Promise<Indicadores>>(),
  obtenerVentas: vi.fn<(senal: AbortSignal) => Promise<ReporteVentas>>(),
}))

vi.mock('@/shared/infrastructure/supabase/client', () => ({ supabase: {} }))
vi.mock('@/modules/admin/infrastructure/supabase-indicadores.repository', () => ({
  indicadoresRepository: { obtener: dobles.obtener },
}))
vi.mock('@/modules/servicios/ui/useServiciosGestion', () => ({
  useServiciosGestion: () => ({ servicios: [], cargando: false, error: null, recargar: vi.fn() }),
}))
vi.mock('@/modules/reportes/infrastructure/reportes.api', () => ({
  reportesRepository: { obtenerVentas: dobles.obtenerVentas },
}))

function reporte(cambios: Partial<ReporteVentas> = {}): ReporteVentas {
  return {
    generado_en: '2026-12-05T10:30:00-03:00',
    ultimo_mes_cerrado: '2026-11',
    fiabilidad: { nivel: 'normal', motivos: [], meses_reales: 24, meses_sinteticos: 0 },
    historico: [],
    pronostico: [],
    mejores_meses: [],
    peores_meses: [],
    por_item: [],
    a_reponer: [],
    comparacion: { estado: 'ausente' },
    ...cambios,
  }
}

const mes = (m: string, monto: number) => ({ mes: m, monto_real: monto, monto_sintetico: 0, monto_modelo: monto })

function sinNaN() {
  expect(document.body.textContent).not.toMatch(/NaN|Infinity/)
}

beforeEach(() => {
  dobles.obtener.mockReset()
  dobles.obtenerVentas.mockReset()
})

describe('ruta tras login', () => {
  const base = { id: 'u', email: 'a@b.cl', nombre: null, esStaff: false, profesionalId: null }
  it('admin a /admin aunque venga con ?volver=, profesional a /profesional, clienta a /mis-reservas', () => {
    expect(rutaTrasIniciarSesion({ ...base, esStaff: true, profesionalId: 'p' } as never, '/checkout')).toBe('/admin')
    expect(rutaTrasIniciarSesion({ ...base, profesionalId: 'p' } as never, null)).toBe('/profesional')
    expect(rutaTrasIniciarSesion(base as never, null)).toBe('/mis-reservas')
  })
})

describe('PanelVentas: bordes numericos', () => {
  it('promedio previo 0: no divide por cero y lo dice', async () => {
    dobles.obtenerVentas.mockResolvedValue(reporte({ historico: [mes('2026-10', 0), mes('2026-11', 500_000)] }))
    render(<PanelVentas />)
    expect(await screen.findByText('Sin meses previos para comparar')).toBeInTheDocument()
    sinNaN()
  })

  it('montos de 9+ digitos se formatean completos', async () => {
    dobles.obtenerVentas.mockResolvedValue(
      reporte({ historico: [mes('2026-10', 1_000_000_000), mes('2026-11', 1_234_567_890)] }),
    )
    render(<PanelVentas />)
    expect((await screen.findAllByText(/1\.234\.567\.890/)).length).toBeGreaterThan(0)
    expect(screen.getByText(/2\.234\.567\.890/)).toBeInTheDocument()
    sinNaN()
  })

  it('ultimo mes en 0 tras meses con venta: −100 %, sin NaN', async () => {
    dobles.obtenerVentas.mockResolvedValue(reporte({ historico: [mes('2026-10', 300), mes('2026-11', 0)] }))
    render(<PanelVentas />)
    expect(await screen.findByText(/−100 %/)).toBeInTheDocument()
    sinNaN()
  })
})

describe('SeccionAnalitica: bordes', () => {
  it('todas canceladas: promedio «—», tasa 100.0 %, sin NaN/Infinity', async () => {
    dobles.obtener.mockImplementation(async (rango) => ({
      ...rango,
      reservas: 3,
      porEstado: { pendiente: 0, confirmada: 0, completada: 0, cancelada: 3 },
      ingresosEstimados: 0,
      clientasDistintas: 2,
      clientasRegistradas: 0,
      porMes: [],
      porServicio: [],
      porProfesional: [],
    }))
    render(<SeccionAnalitica />)
    expect(await screen.findByText('Ingreso promedio por atención')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText('100.0%')).toBeInTheDocument()
    sinNaN()
  })

  it('cancelaciones 0: tasa 0.0 %', async () => {
    dobles.obtener.mockImplementation(async (rango) => ({
      ...rango,
      reservas: 2,
      porEstado: { pendiente: 0, confirmada: 0, completada: 2, cancelada: 0 },
      ingresosEstimados: 999_999_999,
      clientasDistintas: 2,
      clientasRegistradas: 0,
      porMes: [],
      porServicio: [],
      porProfesional: [],
    }))
    render(<SeccionAnalitica />)
    expect(await screen.findByText('0.0%')).toBeInTheDocument()
    expect(screen.getByText(/999\.999\.999/)).toBeInTheDocument()
    sinNaN()
  })
})
