import { fromDatosServicio, toServicio, type ServicioRow } from './servicio.mapper'

function fila(cambios: Partial<ServicioRow> = {}): ServicioRow {
  return {
    id: 7,
    nombre: 'Manicura Completa',
    categoria: 'Uñas',
    descripcion: null,
    duracion_minutos: 60,
    precio_base: 18000,
    activo: true,
    imagen_url: null,
    imagen_encuadre: null,
    descripcion_larga: null,
    incluye: [],
    variantes: null,
    abono: 5000,
    ...cambios,
  }
}

describe('toServicio: abono', () => {
  it('lee el abono de la fila', () => {
    expect(toServicio(fila()).abono).toBe(5000)
  })

  it('trata como 0 una base sin la columna (0015 sin aplicar)', () => {
    const { abono: _omitida, ...sinColumna } = fila()
    // El cast es lo que se quiere probar: el tipo dice que la columna existe y
    // la base sin migrar no la envia.
    expect(toServicio(sinColumna as ServicioRow).abono).toBe(0)
  })
})

describe('fromDatosServicio: abono', () => {
  it('envia el abono tal cual', () => {
    const servicio = toServicio(fila({ abono: 6000 }))
    expect(fromDatosServicio(servicio).abono).toBe(6000)
  })
})

describe('encuadre', () => {
  it('lee un encuadre valido y trata uno invalido o ausente (base sin 0024) como null', () => {
    const valido = { x: 20, y: 80, zoom: 1.5 }
    expect(toServicio(fila({ imagen_encuadre: valido })).imagenEncuadre).toEqual(valido)
    expect(toServicio(fila({ imagen_encuadre: { x: 'a' } })).imagenEncuadre).toBeNull()
    const { imagen_encuadre: _omitida, ...sinColumna } = fila()
    expect(toServicio(sinColumna as ServicioRow).imagenEncuadre).toBeNull()
  })

  it('no envia la columna si el formulario no trae encuadre: no pisa el guardado', () => {
    const { imagenEncuadre: _omitido, ...datos } = toServicio(fila())
    expect(fromDatosServicio(datos)).not.toHaveProperty('imagen_encuadre')
  })

  it('envia null (no el texto "null") si el encuadre es null o invalido', () => {
    const servicio = toServicio(fila())
    expect(fromDatosServicio({ ...servicio, imagenEncuadre: null }).imagen_encuadre).toBeNull()
    const invalido = { x: 150, y: 50, zoom: 1 }
    expect(fromDatosServicio({ ...servicio, imagenEncuadre: invalido }).imagen_encuadre).toBeNull()
    expect(fromDatosServicio({ ...servicio, imagenEncuadre: { x: 30.04, y: 20, zoom: 2 } }).imagen_encuadre)
      .toEqual({ x: 30, y: 20, zoom: 2 })
  })
})
