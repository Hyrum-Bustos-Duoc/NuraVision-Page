import type { MesHistorico } from '../domain/reportes.types'
import { resumirVentas } from './resumir-ventas'

const mes = (m: string, monto: number, sintetico = 0): MesHistorico => ({
  mes: m,
  monto_real: monto - sintetico,
  monto_sintetico: sintetico,
  monto_modelo: monto,
})

/** 14 meses: 2025-10 .. 2026-11, el ultimo cerrado es noviembre. */
const CATORCE = [
  mes('2025-10', 5_000),
  mes('2025-11', 9_000),
  ...['12', '01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map((m, i) =>
    mes(`${i === 0 ? 2025 : 2026}-${m}`, 1_000),
  ),
  mes('2026-11', 1_200),
]

describe('resumirVentas', () => {
  it('historico vacio: null', () => {
    expect(resumirVentas([], [])).toBeNull()
  })

  it('compara el ultimo mes con el promedio de los 12 anteriores, sin incluirse', () => {
    const r = resumirVentas(CATORCE, [])
    // Previos: 2025-11 (9.000) + 11 meses de 1.000 = 20.000 / 12.
    expect(r?.indiceVsPromedio).toBeCloseTo(1_200 / (20_000 / 12))
    expect(r?.ultimoMes.mes).toBe('2026-11')
  })

  it('suma solo los ultimos 12 meses y el mejor mes sale de todo el historico', () => {
    const r = resumirVentas(CATORCE, [])
    expect(r?.totalUltimos12).toBe(11 * 1_000 + 1_200)
    expect(r?.mesesSumados).toBe(12)
    expect(r?.mejorMes.mes).toBe('2025-11')
  })

  it('un solo mes: sin variacion y el proximo mes es el primero del pronostico', () => {
    const pronostico = [{ mes: '2026-12', monto: 10, monto_min: 5, monto_max: 15 }]
    const r = resumirVentas([mes('2026-11', 500)], pronostico)
    expect(r?.indiceVsPromedio).toBeNull()
    expect(r?.proximoMes).toEqual(pronostico[0])
  })

  it('promedio previo en 0: sin variacion (no Infinity)', () => {
    expect(resumirVentas([mes('2026-10', 0), mes('2026-11', 300)], [])?.indiceVsPromedio).toBeNull()
  })

  it('marca la demostracion solo si cae en los 12 meses sumados', () => {
    expect(resumirVentas([mes('2025-10', 5, 5), ...CATORCE.slice(1)], [])?.incluyeDemostracion).toBe(false)
    expect(resumirVentas([...CATORCE.slice(0, -1), mes('2026-11', 9, 4)], [])?.incluyeDemostracion).toBe(true)
  })
})
