// ============================================================================
// NuraVision · Edge Function · admin-cuentas
// ============================================================================
// Crea cuentas de acceso, las elimina y cambia el rol de una cuenta que ya
// existe. Existe porque estas operaciones no se pueden hacer desde el
// navegador, y conviene entender por que antes de tocarla:
//
//   · `auth.admin.createUser`, `deleteUser` y `updateUserById` exigen la
//     service_role key, que salta TODAS las politicas de Row Level Security, y
//     es ademas la unica forma de escribir `app_metadata`, que es donde vive la
//     autorizacion de verdad: ascender a alguien ES escribir ahi. Esa clave no
//     puede viajar al navegador: el bundle es publico y cualquiera la extraeria.
//     Aqui vive como secreto del proyecto, en el servidor, y nunca en el
//     repositorio.
//
//   · `signUp` si funciona desde el navegador, pero crea sesion: daria de alta
//     a la profesional Y dejaria al administrador fuera de la suya. No sirve.
//
// ----------------------------------------------------------------------------
// DESPLIEGUE (hay que hacerlo a mano una vez)
// ----------------------------------------------------------------------------
//   supabase functions deploy admin-cuentas
//
// La clave NO hace falta declararla: Supabase inyecta SUPABASE_URL,
// SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY en el entorno de toda Edge
// Function. Si alguna vez las renombran, se declaran con:
//
//   supabase secrets set NOMBRE=valor
//
// Mientras no este desplegada, el panel recibe un 404 y lo explica en pantalla.
//
// ----------------------------------------------------------------------------
// QUIEN PUEDE LLAMARLA
// ----------------------------------------------------------------------------
// Solo el personal del estudio, y la comprobacion NO se hace con lo que diga el
// cuerpo de la peticion. El JWT que llega se canjea contra Supabase con la anon
// key (`getUser`), y el `app_metadata` que se mira es el que devuelve el
// servidor, no el que el cliente afirme tener. `app_metadata` ademas solo se
// escribe con la service_role key, asi que nadie se asciende solo.
//
// Sin esta puerta, la funcion seria un agujero mucho peor que el que evita:
// cualquiera con la anon key —que es publica— podria crear cuentas.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4'

const CABECERAS_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function respuesta(cuerpo: unknown, status: number): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CABECERAS_CORS, 'Content-Type': 'application/json' },
  })
}

type Rol = 'cliente' | 'profesional' | 'admin'

const ROLES: readonly Rol[] = ['cliente', 'profesional', 'admin']

/** Lo que acepta la funcion. Se valida a mano: el cuerpo llega de fuera. */
interface Peticion {
  accion: 'crear' | 'eliminar' | 'cambiar-rol'
  /** crear: correo de la cuenta nueva. */
  email?: string
  /** crear: contrasenia inicial. */
  password?: string
  /** crear y cambiar-rol: que puede hacer la cuenta. En crear, por omision 'cliente'. */
  rol?: Rol
  /** crear y cambiar-rol: ficha de `profesionales` a la que se vincula. */
  profesionalId?: number
  /** crear: nombre y telefono, que van a user_metadata y de ahi a `perfiles`. */
  nombre?: string
  telefono?: string
  /** eliminar y cambiar-rol: uuid de la cuenta. */
  userId?: string
}

/**
 * Traduce el rol a las DOS marcas de autorizacion, siempre las dos.
 *
 * Es el centro de la funcion y conviene no tocarlo sin leer esto: GoTrue NO
 * reemplaza `app_metadata`, FUSIONA sus claves de primer nivel. Enviar solo
 * `{ profesional_id: 7 }` a una cuenta que tenia `es_staff: true` la deja con
 * las dos marcas, es decir con los permisos del rol anterior intactos. Un
 * descenso que no nombre la marca que retira no es un descenso.
 *
 * De ahi el `null` explicito en la que no corresponde. `null` basta porque las
 * dos funciones que deciden —`es_staff()` y `mi_profesional_id()`— pasan el
 * valor por `coalesce(..., '')` y lo comparan contra una lista cerrada o un
 * regex de digitos, asi que un nulo es indistinguible de una clave ausente.
 *
 * `profesionalId` se admite TAMBIEN con rol `admin`: quien dirige el estudio y
 * ademas atiende tiene las dos cosas, y es deliberado (ver la spec).
 */
function marcasDelRol(rol: Rol, profesionalId: number | null): Record<string, unknown> {
  return {
    es_staff: rol === 'admin' ? true : null,
    profesional_id: profesionalId,
  }
}

/**
 * Comprueba la ficha destino ANTES de escribir nada.
 *
 * Devuelve el motivo del rechazo, o `null` si la ficha sirve. Los motivos son
 * distinguibles entre si a proposito: "no existe" y "ya tiene cuenta" se
 * arreglan de formas distintas, y un mensaje unico obligaria a adivinar cual.
 *
 * `exceptoUserId` es la cuenta que se esta modificando: si la ficha ya es suya,
 * no es un conflicto. Sin esa salvedad, reasignarle a alguien la ficha que ya
 * tenia se rechazaria a si misma.
 */
async function revisarFicha(
  admin: ReturnType<typeof createClient>,
  profesionalId: number,
  exceptoUserId: string | null,
): Promise<{ error: string } | { ficha: { nombre: string; activo: boolean } }> {
  const { data: ficha, error: errorFicha } = await admin
    .from('profesionales')
    .select('id, nombre, activo')
    .eq('id', profesionalId)
    .maybeSingle()

  if (errorFicha) return { error: `No se pudo comprobar la ficha: ${errorFicha.message}` }
  if (!ficha) return { error: `La ficha ${profesionalId} no existe en el equipo.` }

  // Se consulta la replica `perfiles` y no `auth.users` porque es donde vive el
  // indice unico de 0030: asi el rechazo de aqui y el de la base responden al
  // mismo dato, y no puede haber uno que acepte lo que el otro rechaza.
  let yaVinculada = admin
    .from('perfiles')
    .select('id, nombre')
    .eq('profesional_id', profesionalId)

  if (exceptoUserId !== null) yaVinculada = yaVinculada.neq('id', exceptoUserId)

  const { data: ocupada, error: errorOcupada } = await yaVinculada.maybeSingle()

  if (errorOcupada) return { error: `No se pudo comprobar la ficha: ${errorOcupada.message}` }
  if (ocupada) {
    return {
      error:
        `La ficha de ${ficha.nombre} ya tiene una cuenta vinculada. ` +
        'Desvincula esa cuenta primero, o crea una ficha nueva.',
    }
  }

  return { ficha: { nombre: String(ficha.nombre), activo: ficha.activo === true } }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CABECERAS_CORS })
  if (req.method !== 'POST') return respuesta({ error: 'Solo se admite POST.' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!url || !anonKey || !serviceKey) {
    // Se distingue de un fallo de permisos a proposito: es un problema de
    // despliegue, y confundirlo con "no tienes permiso" manda a buscar donde no
    // esta.
    return respuesta({ error: 'La funcion no esta configurada en el servidor.' }, 500)
  }

  // --- Quien llama ---------------------------------------------------------
  const autorizacion = req.headers.get('Authorization') ?? ''
  const token = autorizacion.replace(/^Bearer\s+/i, '')
  if (token === '') return respuesta({ error: 'Falta la sesion.' }, 401)

  const comoVisitante = createClient(url, anonKey)
  const { data: quien, error: errorSesion } = await comoVisitante.auth.getUser(token)

  if (errorSesion || !quien.user) {
    return respuesta({ error: 'La sesion no es valida.' }, 401)
  }

  // Mismo criterio que `public.es_staff()` en 0006/0007: se acepta solo lo que
  // de verdad significa verdadero. Ante la duda, se niega.
  const marca = String(quien.user.app_metadata?.es_staff ?? '').toLowerCase()
  if (!['true', 't', '1'].includes(marca)) {
    return respuesta({ error: 'Se requieren permisos de personal del estudio.' }, 403)
  }

  // --- Que se pide --------------------------------------------------------
  let cuerpo: Peticion
  try {
    cuerpo = await req.json()
  } catch {
    return respuesta({ error: 'El cuerpo de la peticion no es JSON valido.' }, 400)
  }

  const admin = createClient(url, serviceKey, {
    // Una funcion sin navegador no tiene donde guardar una sesion, y no la
    // necesita: cada llamada trae la suya.
    auth: { autoRefreshToken: false, persistSession: false },
  })

  if (cuerpo.accion === 'crear') {
    const email = (cuerpo.email ?? '').trim().toLowerCase()
    const password = cuerpo.password ?? ''
    const rol = cuerpo.rol ?? 'cliente'
    const profesionalId = cuerpo.profesionalId

    if (email === '' || !email.includes('@')) {
      return respuesta({ error: 'El correo no es valido.' }, 400)
    }
    // El minimo de Supabase son 6 caracteres; se comprueba aqui para devolver un
    // mensaje en castellano en vez del suyo.
    if (password.length < 6) {
      return respuesta({ error: 'La contrasenia debe tener al menos 6 caracteres.' }, 400)
    }
    if (!ROLES.includes(rol)) {
      return respuesta({ error: 'El rol no es valido.' }, 400)
    }
    // Una cuenta de profesional SIN ficha entraria a su panel y no encontraria
    // nada: la politica de 0007 cruza `profesional_id` con las reservas, y sin
    // marca no devuelve ni una fila. Es mejor no crearla que crearla a medias.
    if (rol === 'profesional' && (typeof profesionalId !== 'number' || !Number.isInteger(profesionalId))) {
      return respuesta({ error: 'Una cuenta de profesional necesita su ficha vinculada.' }, 400)
    }

    // La ficha se comprueba TAMBIEN al crear, y no solo al cambiar el rol. Antes
    // no se hacia: el alta sobre una ficha que ya tenia cuenta se creaba igual, y
    // desde 0030 fallaria por el indice unico con un 23505 que no dice nada a
    // quien lo lee. Mejor el mismo rechazo con el mismo texto que el cambio de
    // rol, y la cuenta sin crear.
    let avisoFicha: string | null = null
    if (typeof profesionalId === 'number') {
      const revision = await revisarFicha(admin, profesionalId, null)
      if ('error' in revision) return respuesta({ error: revision.error }, 400)
      if (!revision.ficha.activo) {
        avisoFicha =
          `La ficha de ${revision.ficha.nombre} esta desactivada: ` +
          'la cuenta funciona, pero esa profesional no se ofrece para reservar.'
      }
    }

    /**
     * Solo va a `app_metadata` lo que corresponde al rol, y nada mas.
     *
     * Es el metadato en el que se apoyan las politicas de 0006, 0007 y 0010, y
     * el unico que la propia persona no puede editar. Escribir aqui de mas es
     * conceder permisos de mas, asi que se construye explicitamente en vez de
     * volcar lo que venga en el cuerpo de la peticion.
     *
     * Al CREAR se envian solo las marcas que aplican, sin nulos: no hay nada
     * previo que retirar. El `null` explicito hace falta al cambiar el rol, y
     * esta explicado en `marcasDelRol`.
     */
    const metadatos: Record<string, unknown> = {}
    if (rol === 'admin') metadatos.es_staff = true
    if (typeof profesionalId === 'number') metadatos.profesional_id = profesionalId

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      // Nadie va a recibir el correo de confirmacion de una cuenta creada desde
      // el panel, asi que se da por confirmada. Sin esto, GoTrue responde
      // "Email not confirmed" al primer intento de entrar.
      email_confirm: true,
      // El vinculo va en `app_metadata` y no en `user_metadata` porque este
      // ultimo lo puede editar la propia persona: ahi, cualquiera podria
      // asignarse una ficha y leer la agenda de otra.
      app_metadata: metadatos,
      // Estos dos si van en `user_metadata`: son datos de contacto, no permisos,
      // y de ahi los recoge el trigger de 0010 para `perfiles`.
      user_metadata: {
        nombre: (cuerpo.nombre ?? '').trim(),
        telefono: (cuerpo.telefono ?? '').trim(),
      },
    })

    if (error) {
      // 422 es lo que devuelve Supabase cuando el correo ya existe. Se conserva
      // para que el panel pueda decir "ya hay una cuenta con ese correo" en vez
      // de un error genérico.
      return respuesta({ error: error.message }, error.status ?? 400)
    }

    // El trigger `perfil_al_crear_cuenta` de 0010 ya creo su fila en `perfiles`
    // con el rol deducido de estos mismos metadatos; no hay que tocarla aqui.
    return respuesta({ userId: data.user?.id ?? null, email, rol, aviso: avisoFicha }, 200)
  }

  if (cuerpo.accion === 'cambiar-rol') {
    const userId = (cuerpo.userId ?? '').trim()
    const rol = cuerpo.rol
    const profesionalId = cuerpo.profesionalId

    if (userId === '') return respuesta({ error: 'Falta el identificador de la cuenta.' }, 400)

    // No se deja cambiar el rol propio, por lo mismo que no se deja borrar la
    // propia cuenta: quien se descendiera perderia el panel en ese clic, y si
    // fuera el unico personal del estudio no quedaria nadie que pudiera volver a
    // conceder el permiso. Descender a OTRA cuenta de personal si se permite: el
    // caso "dos administradoras y una se va" tiene que poder resolverse.
    if (userId === quien.user.id) {
      return respuesta({ error: 'No puedes cambiar tu propio rol. Pideselo a otra persona del personal.' }, 400)
    }

    if (rol === undefined || !ROLES.includes(rol)) {
      return respuesta({ error: 'El rol no es valido.' }, 400)
    }

    const traeFicha = typeof profesionalId === 'number' && Number.isInteger(profesionalId)

    if (rol === 'profesional' && !traeFicha) {
      return respuesta({ error: 'Una cuenta de profesional necesita su ficha vinculada.' }, 400)
    }
    // Rechazo en vez de ignorar la ficha en silencio: pedir "clienta con ficha"
    // es contradictorio, y tragarselo dejaria al panel creyendo que hizo algo
    // distinto de lo que hizo. Es la misma clase de control que miente que este
    // cambio viene a quitar.
    if (rol === 'cliente' && traeFicha) {
      return respuesta({ error: 'Una cuenta de clienta no puede tener ficha vinculada.' }, 400)
    }

    // La cuenta destino tiene que existir, y se lee del servidor para poder
    // devolver despues el antes y el despues de verdad.
    const { data: destino, error: errorDestino } = await admin.auth.admin.getUserById(userId)
    if (errorDestino || !destino?.user) {
      return respuesta({ error: 'Esa cuenta no existe.' }, 404)
    }

    let aviso: string | null = null
    if (traeFicha) {
      const revision = await revisarFicha(admin, profesionalId as number, userId)
      if ('error' in revision) return respuesta({ error: revision.error }, 400)
      if (!revision.ficha.activo) {
        aviso =
          `La ficha de ${revision.ficha.nombre} esta desactivada: ` +
          'el acceso funciona, pero esa profesional no se ofrece para reservar.'
      }
    }

    // --- Hasta aqui no se ha escrito nada. A partir de aqui, si. -------------
    const { error: errorCambio } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: marcasDelRol(rol, traeFicha ? (profesionalId as number) : null),
    })

    if (errorCambio) {
      return respuesta({ error: errorCambio.message }, errorCambio.status ?? 400)
    }

    // Se RELEE del servidor en vez de devolver lo que se acaba de enviar. La
    // fusion de claves de GoTrue es justo lo que puede dejar una marca vieja en
    // pie, asi que el panel recibe lo que la cuenta tiene de verdad y no lo que
    // esta funcion pretendia dejarle. Si alguna vez cambia ese comportamiento,
    // se vera aqui.
    const { data: despues } = await admin.auth.admin.getUserById(userId)
    const metadatosFinales = despues?.user?.app_metadata ?? {}

    return respuesta(
      {
        userId,
        rol,
        profesionalId: traeFicha ? profesionalId : null,
        // Las dos marcas tal como las devuelve el servidor, para que el panel
        // pueda comprobar el descenso en vez de confiar en el.
        esStaff: metadatosFinales.es_staff ?? null,
        fichaVinculada: metadatosFinales.profesional_id ?? null,
        aviso,
      },
      200,
    )
  }

  if (cuerpo.accion === 'eliminar') {
    const userId = (cuerpo.userId ?? '').trim()
    if (userId === '') return respuesta({ error: 'Falta el identificador de la cuenta.' }, 400)

    // No se deja borrar la propia cuenta: quien lo hiciera perderia el acceso al
    // panel en el mismo clic, y si fuera el unico personal del estudio no
    // quedaria nadie que pudiera volver a entrar.
    if (userId === quien.user.id) {
      return respuesta({ error: 'No puedes eliminar tu propia cuenta.' }, 400)
    }

    const { error } = await admin.auth.admin.deleteUser(userId)
    if (error) return respuesta({ error: error.message }, error.status ?? 400)

    // La fila de `perfiles` cae por la clave foranea a auth.users si la tiene, y
    // si no, el panel la borra aparte. No se asume aqui.
    return respuesta({ userId }, 200)
  }

  return respuesta({ error: 'Accion no reconocida.' }, 400)
})
