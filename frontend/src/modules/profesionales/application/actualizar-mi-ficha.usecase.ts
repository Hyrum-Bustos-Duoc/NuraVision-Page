import type { ProfesionalRepository } from '../domain/profesional.repository'
import type { FichaPropia } from '../domain/profesional.types'
import { LARGO_MAXIMO_RESENA, motivoParaNoGuardarMiFicha } from '../domain/profesional.reglas'

export { LARGO_MAXIMO_RESENA }

/**
 * Guarda la resena, la foto y el encuadre de la ficha propia.
 *
 * Normaliza antes de enviar: recorta la resena y convierte el vacio a `null`,
 * que es lo que significa "no hay resena" en la columna. La funcion de la base
 * hace lo mismo, y es deliberado que las dos capas coincidan: aqui es para no
 * gastar un viaje, y alli es la garantia.
 */
export async function actualizarMiFicha(
  repo: ProfesionalRepository,
  datos: FichaPropia,
): Promise<FichaPropia> {
  const motivo = motivoParaNoGuardarMiFicha(datos)
  if (motivo !== null) throw new Error(motivo)

  const limpio = (valor: string | null): string | null => {
    const texto = (valor ?? '').trim()
    return texto === '' ? null : texto
  }

  return repo.actualizarMiFicha({
    biografia: limpio(datos.biografia),
    avatarUrl: limpio(datos.avatarUrl),
    // El encuadre NO se normaliza: `null` es un valor con significado —centrado,
    // y lo que hay que escribir al cambiar la foto—, no un vacio que corregir.
    avatarEncuadre: datos.avatarEncuadre,
  })
}
