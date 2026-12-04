import { describe, expect, it } from 'vitest'
import type { Professional, WeeklyAvailability } from '@/shared/types'
import { esMesActual, getMonthDays, mesActualEnElEstudio } from './availability'

const ABIERTO = { enabled: true, start: '10:00', end: '13:00', breaks: [] }
const SEMANA: WeeklyAvailability = {
  0: { ...ABIERTO }, 1: { ...ABIERTO }, 2: { ...ABIERTO }, 3: { ...ABIERTO },
  4: { ...ABIERTO }, 5: { ...ABIERTO }, 6: { ...ABIERTO },
}
const PRO: Professional = {
  id: '1', name: 'Berenice', role: 'Manicurista', experienceYears: 0, bio: '',
  availability: SEMANA, serviceIds: [],
}

describe('calendario de reserva · fechas pasadas', () => {
  it('los dias anteriores a hoy quedan «pasado» y no se pueden elegir', () => {
    const dias = getMonthDays(2027, 2, PRO, [], '2027-03-15')
    expect(dias.filter((d) => d.dateISO < '2027-03-15').every((d) => d.status === 'pasado')).toBe(true)
    expect(dias.find((d) => d.dateISO === '2027-03-14')?.status).toBe('pasado')
  })

  it('hoy no es pasado y se marca como hoy', () => {
    const hoy = getMonthDays(2027, 2, PRO, [], '2027-03-15').find((d) => d.dateISO === '2027-03-15')
    expect(hoy?.status).not.toBe('pasado')
    expect(hoy?.esHoy).toBe(true)
  })

  it('un mes entero anterior queda todo pasado', () => {
    const dias = getMonthDays(2027, 1, PRO, [], '2027-03-15')
    expect(dias.every((d) => d.status === 'pasado')).toBe(true)
  })

  it('el calendario abre en el mes de hoy y no retrocede de ahi', () => {
    expect(mesActualEnElEstudio('2027-03-15')).toEqual({ year: 2027, month: 2 })
  })
  it('esMesActual es verdadero en el mes de hoy y antes', () => {
    const a = mesActualEnElEstudio()
    expect(esMesActual(a)).toBe(true)
    expect(esMesActual({ year: a.year, month: a.month + 1 })).toBe(false)
  })
})
