import type { UsuarioRol } from '@/shared/types/supabase'

export type { UsuarioRol }

/**
 * Una persona con cuenta, vista por el estudio.
 *
 * Sale de `public.perfiles`, no de `auth.users`: esa tabla exige la
 * service_role key y el navegador no la puede leer. `perfiles` la replica en lo
 * que el panel necesita, y la mantiene al dia el trigger de 0010.
 *
 * Por eso `email` es nullable aunque toda cuenta tenga uno: si el trigger no
 * hubiera corrido para una fila antigua, el dato faltaria. Mentirle al tipo lo
 * unico que conseguiria es un `undefined` pintado en la tabla.
 */
export interface Usuario {
  /** uuid de la cuenta. El mismo que `auth.uid()`. */
  id: string
  /**
   * Nunca vacio: la columna es NOT NULL y la migracion garantiza un valor —el
   * nombre del registro, o la parte local del correo—.
   */
  nombre: string
  email: string | null
  telefono: string | null
  rol: UsuarioRol
  /**
   * Ficha de `profesionales` vinculada, o `null`.
   *
   * Es una replica de `app_metadata.profesional_id`, que cada sesion solo puede
   * leer de si misma: sin ella el panel no podria decir a que profesional
   * corresponde una cuenta que no es la propia.
   */
  profesionalId: string | null
  /**
   * Cumpleaños declarado al registrarse, 'YYYY-MM-DD', o `null` si no lo dio o
   * era invalido. Replica validada de `user_metadata` (0016). El panel solo
   * muestra dia y mes: el año y la edad no se pidieron.
   */
  fechaNacimiento: string | null
  /** ISO. Cuando se creo la cuenta. */
  creadoEn: string
}

/**
 * Lo que el panel puede corregir de un perfil ya existente.
 *
 * Los textos son `string` y NO `string | null`, aunque al leerlos se normalice el
 * vacio a `null`. El motivo es concreto: `perfiles.nombre` es NOT NULL, y no se
 * puede comprobar desde el navegador si `telefono` tambien lo es. Mandar `null`
 * arriesga un 23502 —el mismo error que tumbo la carga inicial de 0010—, mientras
 * que la cadena vacia funciona con las dos formas de la columna y el mapper la
 * trata como ausente al volver a leerla.
 */
export interface DatosPerfil {
  nombre: string
  telefono: string
}

/**
 * Un cambio de rol, con la ficha obligatoria SOLO donde hace falta.
 *
 * Es una union discriminada y no `{ rol, profesionalId? }` por un motivo que se
 * nota al usarla: ascender a profesional sin ficha deja de ser un error que se
 * descubre en el servidor y pasa a ser codigo que no compila. La ficha es
 * obligatoria para 'profesional', opcional para 'admin' —quien dirige el estudio
 * y ademas atiende tiene las dos cosas— e inexpresable para 'cliente', que es
 * justo lo que la Edge Function rechaza.
 *
 * `profesionalId` es `string` como en `Usuario`, y la infraestructura lo
 * convierte al `bigint` que espera la base. El dominio no sabe de bigints.
 */
export type CambioDeRol =
  | { rol: 'cliente' }
  | { rol: 'profesional'; profesionalId: string }
  | { rol: 'admin'; profesionalId?: string }

/**
 * Lo que el servidor dice que quedo, no lo que se le pidio.
 *
 * CUALES SON PRUEBA Y CUALES SON ECO, porque mezclarlos vacia la comprobacion:
 *
 * - `esStaff` y `fichaVinculada` vienen RELEIDOS de `auth.users` despues de
 *   escribir. Son la prueba de que el descenso retiro la marca anterior, y no
 *   la suposicion de que lo hizo: GoTrue FUSIONA las claves de `app_metadata`
 *   en vez de reemplazarlas, asi que una marca vieja puede quedar en pie. El
 *   caso de uso compara estos dos contra lo que se pidio y falla si difieren.
 * - `userId`, `rol` y `profesionalId` son ECO de la peticion, no lectura del
 *   servidor. Sirven para que el panel sepa a que fila se refiere la respuesta;
 *   no valen como confirmacion de nada.
 */
export interface ResultadoCambioDeRol {
  userId: string
  rol: UsuarioRol
  /** La ficha que quedo vinculada, o `null`. */
  profesionalId: string | null
  esStaff: boolean
  fichaVinculada: string | null
  /** Advertencia que no impide el cambio, p. ej. una ficha desactivada. */
  aviso: string | null
}

/**
 * Lo que una cuenta corrige de si misma desde «Mi perfil», ya normalizado.
 *
 * No reutiliza `DatosPerfil` porque no son el mismo contrato: ese es lo que el
 * personal corrige de OTRA cuenta (`nombre` y `telefono`, por la tabla), y este
 * es lo que una cuenta corrige de SI MISMA, con el cumpleaños incluido y por la
 * funcion `actualizar_mi_perfil`. Reemplaza los tres campos en cada guardado
 * (no es un parche). `telefono` es el canonico `+56XXXXXXXXX` o `''` (sin
 * telefono), por lo mismo que en `DatosPerfil`.
 */
export interface DatosPerfilPropio {
  nombre: string
  telefono: string
  /** 'YYYY-MM-DD' o `null` (sin cumpleaños). */
  fechaNacimiento: string | null
}

/** Los tres datos personales tal como quedaron guardados, leidos como en `Usuario`. */
export type DatosPersonales = Pick<Usuario, 'nombre' | 'telefono' | 'fechaNacimiento'>

/**
 * Lo que hace falta para dar de alta una cuenta.
 *
 * No se puede hacer desde el navegador: `auth.admin.createUser` exige la
 * service_role key. Va por la Edge Function `admin-cuentas`.
 */
export interface NuevaCuenta {
  email: string
  password: string
  nombre: string
  telefono: string
  rol: UsuarioRol
  /** Obligatoria si `rol` es 'profesional': sin ficha, su panel sale vacio. */
  profesionalId?: string
}

/** Etiquetas de los roles, para no repetirlas en cada pantalla. */
export const ETIQUETA_ROL: Record<UsuarioRol, string> = {
  cliente: 'Clienta',
  profesional: 'Profesional',
  admin: 'Administración',
}

export const ROLES: UsuarioRol[] = ['cliente', 'profesional', 'admin']
