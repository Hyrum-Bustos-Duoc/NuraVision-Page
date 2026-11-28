import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Professional, WeeklyAvailability } from '@/shared/types'
import { TODAY_ISO } from '@/shared/data/seed'
import { getNextAvailableSlots } from './availability'

/**
 * De que fecha parten las «Próximas horas».
 *
 * Antes partian de `TODAY_ISO`, el "hoy" fijo con que se generan los datos de
 * ejemplo (2026-09-01), asi que las tarjetas de /profesionales etiquetaban como
 * «Hoy» y «Mañana» a dos dias de septiembre de 2026 pasara el tiempo que
 * pasara. Estos tests fijan que ahora parten del dia real del estudio.
 */

// Escrito a mano y no con `Object.fromEntries`: `WeeklyAvailability` exige las
// siete claves numericas, y el objeto que devuelve esa funcion se tipa con
// clave string, asi que no encaja sin un `as unknown` que taparia errores.
const ABIERTO = { enabled: true, start: '10:00', end: '13:00', breaks: [] }

const TODOS_LOS_DIAS: WeeklyAvailability = {
  0: { ...ABIERTO },
  1: { ...ABIERTO },
  2: { ...ABIERTO },
  3: { ...ABIERTO },
  4: { ...ABIERTO },
  5: { ...ABIERTO },
  6: { ...ABIERTO },
}

const BERENICE: Professional = {
  id: '1',
  name: 'Berenice',
  role: 'Manicurista',
  experienceYears: 0,
  bio: '',
  availability: TODOS_LOS_DIAS,
  serviceIds: [],
}

afterEach(() => {
  vi.useRealTimers()
})

describe('getNextAvailableSlots · desde que dia busca', () => {
  it('parte del dia real, no de la fecha de los datos de ejemplo', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-15T14:00:00Z'))

    const [primera] = getNextAvailableSlots(BERENICE, [], 1)

    expect(primera.dateISO).toBe('2027-03-15')
    expect(primera.label).toMatch(/^Hoy /)
  })

  it('«Mañana» es el dia siguiente al real', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-15T14:00:00Z'))

    // 10:00, 10:30 y 11:00 del mismo dia caben antes de pasar al siguiente, asi
    // que se piden suficientes para cruzar la medianoche.
    const horas = getNextAvailableSlots(BERENICE, [], 12)
    const manana = horas.find((h) => h.dateISO === '2027-03-16')

    expect(manana).toBeDefined()
    expect(manana?.label).toMatch(/^Mañana /)
  })

  /**
   * El dia es el DEL ESTUDIO, no el del dispositivo. A las 01:00 UTC del 16 de
   * marzo en Chile (UTC-3) todavia es el 15: la agenda del salon manda, para
   * que una clienta en otra zona no vea como «Hoy» un dia en que el estudio no
   * la espera.
   */
  it('usa el dia de Chile y no el del dispositivo', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-16T01:00:00Z'))

    const [primera] = getNextAvailableSlots(BERENICE, [], 1)

    expect(primera.dateISO).toBe('2027-03-15')
  })

  it('ya no depende de TODAY_ISO', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-03-15T14:00:00Z'))

    const [primera] = getNextAvailableSlots(BERENICE, [], 1)

    expect(primera.dateISO).not.toBe(TODAY_ISO)
  })

  // El parametro explicito sigue mandando: lo usa el calendario del asistente,
  // que busca desde la fecha que la clienta tiene abierta.
  it('respeta la fecha que le pasen', () => {
    const [primera] = getNextAvailableSlots(BERENICE, [], 1, '2027-06-01')

    expect(primera.dateISO).toBe('2027-06-01')
  })
})
