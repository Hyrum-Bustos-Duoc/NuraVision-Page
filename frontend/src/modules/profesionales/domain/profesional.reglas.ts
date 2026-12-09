import type { DatosProfesional, FichaPropia } from './profesional.types'

/** Tope que tambien impone la base en 0010 (`profesionales_experiencia_razonable`). */
export const MAX_EXPERIENCIA = 70

/**
 * Se valida en el dominio y no en el formulario, para que la regla valga por
 * cualquier via de escritura. El tope de experiencia lo comprueba ademas la base:
 * si solo lo hiciera Postgres, el mensaje que llegaria a pantalla nombraria la
 * restriccion en vez de decir que corregir.
 */
export function motivoParaNoGuardarProfesional(datos: DatosProfesional): string | null {
  if (datos.nombre.trim() === '') return 'El nombre es obligatorio.'
  if (datos.especialidad.trim() === '') return 'La especialización es obligatoria.'

  if (!Number.isInteger(datos.experienciaAnios) || datos.experienciaAnios < 0) {
    return 'Los años de experiencia deben ser un número entero positivo.'
  }
  if (datos.experienciaAnios > MAX_EXPERIENCIA) {
    return `Los años de experiencia no pueden pasar de ${MAX_EXPERIENCIA}.`
  }
  return null
}

/**
 * Tope de la resena propia, en caracteres.
 *
 * El mismo numero que `actualizar_mi_ficha` aplica en la base (0030). Esta
 * copia no es la garantia —la base rechaza igual si alguien llama sin pasar por
 * aqui—: existe para poder avisar mientras se escribe, en vez de perder el texto
 * al guardar.
 *
 * El panel del estudio NO lo aplica, y es deliberado: quien redacta la ficha
 * publica de otra persona puede necesitar mas espacio.
 */
export const LARGO_MAXIMO_RESENA = 2000

/** Por que NO se puede guardar la ficha propia, o `null` si se puede. */
export function motivoParaNoGuardarMiFicha(datos: FichaPropia): string | null {
  if ((datos.biografia ?? '').trim().length > LARGO_MAXIMO_RESENA) {
    return `La reseña admite hasta ${LARGO_MAXIMO_RESENA.toLocaleString('es-CL')} caracteres.`
  }
  return null
}
