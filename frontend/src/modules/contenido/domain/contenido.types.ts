import type { Encuadre } from '@/shared/types'

/**
 * Contenido editable del sitio (Panel -> Contenido).
 *
 * Los titulos con una palabra destacada se escriben con asteriscos:
 * "Belleza en el estudio, *cuidado* en casa". Un salto de linea en el texto
 * es un salto de linea en pantalla. Ver `fragmentosConEnfasis`.
 */

export interface Enlace {
  eyebrow: string
  titulo: string
  enlace: string
}

export interface Paso {
  titulo: string
  detalle: string
}

export interface ImagenesSitio {
  /** Banda NuraVision IA. */
  bandaIA: string | null
  /** Panel derecho del inicio de sesion. */
  login: string | null
}

export type ClaveImagen = keyof ImagenesSitio

/**
 * Fotos que rotan en las dos tarjetas de la portada, en el orden en que se
 * muestran. Una lista vacia es valida: la tarjeta queda sin foto, a rayas.
 */
export interface CarruselesSitio {
  /** Tarjeta "El estudio". */
  estudio: string[]
  /** Tarjeta "La tienda". */
  tienda: string[]
}

export type ClaveCarrusel = keyof CarruselesSitio

/** Prefijo del nombre de archivo en el bucket: dice a que hueco pertenece cada foto. */
export type DestinoFoto = ClaveImagen | `carrusel-${ClaveCarrusel}`

/** Consejos de una opcion del analisis IA. El id no se edita: lo usa el codigo. */
export interface OpcionAnalisisEditable {
  label: string
  tips: { titulo: string; detalle: string }[]
}

export interface ContenidoSitio {
  anuncios: string[]
  imagenes: ImagenesSitio
  /**
   * Encuadre de cada foto de `imagenes`; `null` = centrado. Va aparte y no
   * dentro de `imagenes` (como proponia design.md §1) para que las claves de
   * `imagenes` sigan siendo solo fotos: `ClaveImagen` y el filtro de origenes
   * recorren esas claves.
   */
  encuadres: Record<ClaveImagen, Encuadre | null>
  carruseles: CarruselesSitio
  portada: {
    etiqueta: string
    titulo: string
    descripcion: string
    botonReservar: string
    botonTienda: string
    tarjetaEstudio: Enlace
    tarjetaTienda: Enlace
  }
  servicios: Enlace
  tienda: Enlace & { entregas: Paso[] }
  bandaIA: {
    eyebrow: string
    titulo: string
    pasos: Paso[]
    hallazgos: string[]
    boton: string
    aviso: string
  }
  comoFunciona: { titulo: string; pasos: Paso[] }
  equipo: Enlace
  ctaFinal: { titulo: string; descripcion: string; boton: string }
  login: { cita: string; firma: string }
  footer: {
    newsletterTitulo: string
    newsletterDestacado: string
    direccion: string
    horario: string
    telefono: string
    email: string
  }
  /** Por id de opcion: manos, piel, cuero. */
  analisis: Record<string, OpcionAnalisisEditable>
}
