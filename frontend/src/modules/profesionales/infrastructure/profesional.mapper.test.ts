import { fromDatosProfesional, toProfesional, type ProfesionalRow } from './profesional.mapper'

/** Encuadre del retrato (0024, T13 nv-qa): el unico mapper de los tres sin test. */
const fila = (cambios: Partial<ProfesionalRow> = {}): ProfesionalRow => ({
  id: 1,
  nombre: 'Berenice',
  especialidad: 'Manicurista',
  avatar_url: '/foto.webp',
  avatar_encuadre: null,
  activo: true,
  experiencia_anios: 3,
  biografia: null,
  categoria: null,
  ...cambios,
})

describe('avatar_encuadre', () => {
  it('lee null, valido, fuera de rango, claves de mas y tipo incorrecto', () => {
    expect(toProfesional(fila()).avatarEncuadre).toBeNull()
    expect(toProfesional(fila({ avatar_encuadre: { x: 30, y: 20, zoom: 2 } })).avatarEncuadre).toEqual({ x: 30, y: 20, zoom: 2 })
    expect(toProfesional(fila({ avatar_encuadre: { x: 30, y: 101, zoom: 2 } })).avatarEncuadre).toBeNull()
    expect(toProfesional(fila({ avatar_encuadre: { x: 30, y: 20, zoom: 2, r: 9 } })).avatarEncuadre).toEqual({ x: 30, y: 20, zoom: 2 })
    expect(toProfesional(fila({ avatar_encuadre: '{"x":30,"y":20,"zoom":2}' })).avatarEncuadre).toBeNull()
  })

  it('base sin 0024 (columna ausente) se lee como null', () => {
    const { avatar_encuadre: _omitida, ...sinColumna } = fila()
    expect(toProfesional(sinColumna as ProfesionalRow).avatarEncuadre).toBeNull()
  })

  it('sin avatarEncuadre en los datos no envia la columna; null e invalido viajan como null', () => {
    const base = { ...toProfesional(fila()), servicioIds: [] }
    const { avatarEncuadre: _omitido, ...sinEncuadre } = base
    expect(fromDatosProfesional(sinEncuadre)).not.toHaveProperty('avatar_encuadre')
    expect(fromDatosProfesional({ ...base, avatarEncuadre: null }).avatar_encuadre).toBeNull()
    expect(fromDatosProfesional({ ...base, avatarEncuadre: { x: 0, y: 0, zoom: 4 } }).avatar_encuadre).toBeNull()
  })
})
