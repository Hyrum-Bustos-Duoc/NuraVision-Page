import { expect, test, type Page, type Request } from '@playwright/test'
import { simularSesion, simularSesionStaff, sesionSimulada, type CuentaSimulada } from './fixtures/sesion'

/**
 * Incorporacion de profesionales (openspec/changes/incorporacion-profesionales),
 * tareas 6.1 y 6.3.
 *
 * El recorrido completo: una clienta se registra, el personal la asciende desde
 * el panel, su sesion ABIERTA sigue siendo de clienta, y solo al volver a entrar
 * aparece su agenda.
 *
 * La base y la Edge Function se sirven desde memoria con `page.route`, como el
 * resto de los specs de este repo: no se toca ningun proyecto real ni hace falta
 * ninguna credencial. Lo que esto comprueba es el comportamiento de la
 * aplicacion —a quien deja pasar, que pide a la base y que envia a la funcion—,
 * NO las politicas de RLS, que solo se pueden comprobar contra una base con la
 * migracion 0030 aplicada.
 *
 * El paso que hace valiosa la prueba es el tercero: si se omitiera el reinicio
 * de sesion, la agenda no apareceria. Los permisos viajan dentro del token, y
 * una sesion emitida antes del ascenso conserva los permisos de antes.
 */

test.use({ timezoneId: 'America/Santiago', locale: 'es-CL' })

const MIA = 1
const OTRA = 2

const ANA: CuentaSimulada = {
  id: '00000000-0000-4000-8000-0000000000aa',
  email: 'ana@correo.cl',
  // Sin ninguna marca: es lo que `signUp` deja en una cuenta recien registrada.
  app_metadata: {},
  user_metadata: { nombre: 'Ana Pérez', telefono: '+56911112222' },
}

/** La misma cuenta despues del ascenso, tal como la deja `admin-cuentas`. */
const ANA_ASCENDIDA: CuentaSimulada = { ...ANA, app_metadata: { profesional_id: MIA } }

/** Personal del estudio: el mismo id que usa `simularSesionStaff`. */
const PERSONAL = '00000000-0000-4000-8000-000000000001'

const PROFESIONALES = [
  { id: MIA, nombre: 'Daniela Soto', especialidad: 'Manicurista', avatar_url: null, avatar_encuadre: null, activo: true, experiencia_anios: 4, biografia: null, categoria: 'unas' },
  { id: OTRA, nombre: 'Berenice', especialidad: 'Estilista', avatar_url: null, avatar_encuadre: null, activo: true, experiencia_anios: 2, biografia: null, categoria: 'cabello' },
]

const SERVICIOS = [
  { id: 6, nombre: 'Manicure rusa', categoria: 'unas', descripcion: null, imagen_url: null, imagen_encuadre: null, descripcion_larga: null, incluye: [], variantes: null, duracion_minutos: 60, precio_base: 25000, activo: true, abono: 0 },
]

/** Lunes a sabado de 10:00 a 19:00, como el estudio. */
const disponibilidad = (profesionalId: number) =>
  [1, 2, 3, 4, 5, 6].map((dia) => ({
    id: profesionalId * 10 + dia,
    profesional_id: profesionalId,
    dia_semana: dia,
    hora_inicio: '10:00:00',
    hora_fin: '19:00:00',
    activo: true,
    bloques_bloqueados: [],
  }))

type Perfil = {
  id: string
  nombre: string
  telefono: string | null
  email: string
  rol: 'cliente' | 'profesional' | 'admin'
  profesional_id: number | null
  creado_en: string
  fecha_nacimiento: string | null
}

const perfilDeAna: Perfil = {
  id: ANA.id,
  nombre: 'Ana Pérez',
  telefono: '+56911112222',
  email: ANA.email,
  rol: 'cliente',
  profesional_id: null,
  creado_en: '2026-12-08T12:00:00Z',
  fecha_nacimiento: null,
}

const perfilDelPersonal: Perfil = {
  id: PERSONAL,
  nombre: 'Jefa Nura',
  telefono: null,
  email: 'staff@nura.test',
  rol: 'admin',
  profesional_id: null,
  creado_en: '2026-01-01T12:00:00Z',
  fecha_nacimiento: null,
}

let secuencia = 500
function reserva(profesionalId: number, fecha: string, hora: [string, string], cliente: string, estado = 'confirmada') {
  secuencia += 1
  return {
    id: secuencia,
    servicio_id: 6,
    profesional_id: profesionalId,
    cliente_id: null,
    fecha,
    hora_inicio: `${hora[0]}:00`,
    hora_fin: `${hora[1]}:00`,
    cliente_nombre: cliente,
    cliente_email: 'clienta@correo.cl',
    cliente_telefono: null,
    codigo: `NV-${secuencia}`,
    estado,
    detalles_extra: null,
    abono: 0,
  }
}

/** Fecha 'YYYY-MM-DD' de un instante en Chile, calculada aparte de la app. */
function fechaEnChile(instante: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(instante)
}

/** Valor de un filtro de PostgREST: `profesional_id=eq.1` -> '1'. */
function filtro(url: URL, columna: string, operador: 'eq' | 'in'): string | null {
  const valor = url.searchParams.get(columna)
  if (!valor?.startsWith(`${operador}.`)) return null
  return valor.slice(operador.length + 1)
}

/**
 * Sirve la base y la Edge Function desde memoria.
 *
 * `perfiles` es un arreglo mutable: el doble de `admin-cuentas` lo reescribe al
 * cambiar un rol, imitando lo que hace de verdad el trigger `sincronizar_perfil`
 * de 0010 sobre la replica. Sin eso el panel mostraria el rol anterior tras
 * recargar la lista y pareceria que el cambio no se guardo.
 */
async function simularBase(page: Page, reservas: ReturnType<typeof reserva>[]) {
  const perfiles: Perfil[] = [{ ...perfilDeAna }, { ...perfilDelPersonal }]
  const pedidasReservas: URL[] = []
  const cambiosDeRol: Request[] = []
  const horariosGuardados: unknown[] = []

  await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }))
  await page.route('**/rest/v1/perfiles*', (route) => route.fulfill({ json: perfiles }))
  await page.route('**/rest/v1/profesionales*', (route) => route.fulfill({ json: PROFESIONALES }))
  await page.route('**/rest/v1/servicios*', (route) => {
    const ids = (filtro(new URL(route.request().url()), 'id', 'in') ?? '()').replace(/[()]/g, '').split(',')
    return route.fulfill({ json: SERVICIOS.filter((s) => ids.includes(String(s.id))) })
  })
  await page.route('**/rest/v1/disponibilidad*', (route) => {
    const peticion = route.request()
    if (peticion.method() !== 'GET') {
      const filas = peticion.postDataJSON() as unknown[]
      horariosGuardados.push(filas)
      return route.fulfill({ json: filas })
    }
    // El panel pide el horario de una ficha con `eq` y el del equipo con `in`.
    const url = new URL(peticion.url())
    const una = filtro(url, 'profesional_id', 'eq')
    const varias = filtro(url, 'profesional_id', 'in')
    const ids = una !== null ? [una] : (varias?.replace(/[()]/g, '').split(',') ?? [])
    return route.fulfill({ json: ids.flatMap((id) => disponibilidad(Number(id))) })
  })
  await page.route('**/rest/v1/reservas*', (route) => {
    const url = new URL(route.request().url())
    pedidasReservas.push(url)
    const profesional = filtro(url, 'profesional_id', 'eq')
    return route.fulfill({
      json: reservas.filter((r) => profesional === null || String(r.profesional_id) === profesional),
    })
  })

  await page.route('**/auth/v1/signup**', (route) => {
    const cuerpo = route.request().postDataJSON() as { email: string; data: Record<string, unknown> }
    // Proyecto con autoconfirmacion: `signUp` devuelve sesion, que es el caso en
    // que la clienta queda dentro con un token sin ninguna marca.
    const { sesion } = sesionSimulada({ ...ANA, email: cuerpo.email, user_metadata: cuerpo.data })
    return route.fulfill({ json: sesion })
  })

  await page.route('**/functions/v1/admin-cuentas', (route) => {
    const peticion = route.request()
    cambiosDeRol.push(peticion)
    const cuerpo = peticion.postDataJSON() as {
      accion: string
      userId: string
      rol: 'cliente' | 'profesional' | 'admin'
      profesionalId?: number
    }
    if (cuerpo.accion !== 'cambiar-rol') return route.fulfill({ status: 400, json: { error: 'Accion no reconocida.' } })

    const ficha = cuerpo.profesionalId ?? null
    const indice = perfiles.findIndex((p) => p.id === cuerpo.userId)
    perfiles[indice] = { ...perfiles[indice], rol: cuerpo.rol, profesional_id: ficha }

    return route.fulfill({
      json: {
        userId: cuerpo.userId,
        rol: cuerpo.rol,
        profesionalId: ficha,
        // Las dos marcas releidas del servidor, como las devuelve la funcion.
        esStaff: cuerpo.rol === 'admin' ? true : null,
        fichaVinculada: ficha,
        aviso: null,
      },
    })
  })

  return { pedidasReservas, cambiosDeRol, horariosGuardados }
}

/** Las marcas de autorizacion de la sesion que hay guardada en el navegador. */
async function marcasDeLaSesion(page: Page) {
  return page.evaluate(() => {
    const clave = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))
    if (!clave) return null
    return JSON.parse(localStorage.getItem(clave)!).user.app_metadata as Record<string, unknown>
  })
}

test('registro como clienta, ascenso desde el panel, reinicio de sesión y agenda propia', async ({ page }) => {
  const hoy = fechaEnChile(new Date())
  const base = await simularBase(page, [
    reserva(MIA, hoy, ['10:00', '11:00'], 'Valentina Rojas'),
    reserva(OTRA, hoy, ['12:00', '13:00'], 'Camila Fuentes'),
  ])

  // --- 1. Se registra como clienta -----------------------------------------
  await page.goto('/registro')
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toBeVisible()
  // Los campos de Register.tsx no tienen etiqueta asociada (deuda previa), por
  // eso se buscan por autocomplete, igual que en registro-cumpleanos.spec.ts.
  await page.locator('input[autocomplete="given-name"]').fill('Ana')
  await page.locator('input[autocomplete="family-name"]').fill('Pérez')
  await page.locator('input[autocomplete="email"]').fill(ANA.email)
  await page.locator('input[autocomplete="tel"]').fill('+56911112222')
  await page.locator('input[autocomplete="new-password"]').fill('Clave1234')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Crear cuenta' }).click()

  // Queda con sesion y SIN ninguna marca de autorizacion: es una clienta.
  await expect.poll(() => marcasDeLaSesion(page)).toEqual({})
  await expect(page.getByRole('heading', { name: 'Crea tu cuenta' })).toHaveCount(0)

  // Y el panel profesional no la deja pasar, porque todavia no tiene ficha.
  await page.goto('/profesional/agenda')
  await expect(page).toHaveURL(/\/login/)

  // --- 2. El personal la asciende ------------------------------------------
  await simularSesionStaff(page)
  await page.goto('/admin/usuarios')
  await expect(page.getByRole('heading', { name: 'Usuarios y roles' })).toBeVisible()

  await page.getByRole('button', { name: 'Cambiar el rol de Ana Pérez' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Rol nuevo').selectOption('profesional')
  await modal.getByLabel('Ficha del equipo').selectOption(String(MIA))
  await modal.getByRole('button', { name: 'Cambiar el rol' }).click()

  // El aviso de volver a entrar no es cortesia: es la unica forma de que el
  // cambio se note, y sin el el personal concluye que no funciono.
  await expect(page.getByRole('status')).toContainText(/cerrar sesión y volver a entrar/)
  expect(base.cambiosDeRol).toHaveLength(1)
  expect(base.cambiosDeRol[0].postDataJSON()).toEqual({
    accion: 'cambiar-rol',
    userId: ANA.id,
    rol: 'profesional',
    // Numero, no texto: es lo que espera `app_metadata` y lo que compara la
    // politica de 0007 tras el cast.
    profesionalId: MIA,
  })
  // La lista se recarga y muestra el rol nuevo, leido de la replica.
  await expect(page.getByRole('row', { name: /Ana Pérez/ })).toContainText('Profesional')

  // --- 3. SIN reinicio de sesion ------------------------------------------
  // Se repone la sesion de Ana con las MISMAS marcas que tenia antes del
  // ascenso, que es lo que conserva un token ya emitido: el cambio de rol no
  // reescribe las sesiones vivas. Es el paso que da valor a la prueba; si el
  // ascenso surtiera efecto sobre la sesion ya abierta, esta parte fallaria.
  await simularSesion(page, ANA)
  const pedidasAntes = base.pedidasReservas.length
  await page.goto('/profesional/agenda')
  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { name: 'Mi agenda' })).toHaveCount(0)
  expect(base.pedidasReservas.length).toBe(pedidasAntes)

  // --- 4. Vuelve a entrar: ahora si, con su agenda real --------------------
  await simularSesion(page, ANA_ASCENDIDA)
  await page.goto('/profesional/agenda')
  await expect(page.getByRole('heading', { name: 'Mi agenda' })).toBeVisible()
  await expect(page.getByText('Valentina Rojas')).toBeVisible()
  await expect(page.getByText('Manicure rusa')).toBeVisible()
  // Y solo las de su ficha: la de la otra profesional no se pide ni se pinta.
  await expect(page.getByText('Camila Fuentes')).toHaveCount(0)
  const deLaAgenda = base.pedidasReservas.slice(pedidasAntes)
  expect(deLaAgenda.length).toBeGreaterThan(0)
  for (const url of deLaAgenda) {
    expect(url.searchParams.get('profesional_id')).toBe(`eq.${MIA}`)
  }
})

/**
 * Tarea 6.3 · «Administracion y ficha propia pueden coexistir».
 *
 * Lo que esto comprueba es la mitad que depende de la aplicacion: que la misma
 * sesion entra a los dos paneles, que el listado de reservas NO se filtra por su
 * ficha —lee las de todas— y que el guardado del horario viaja con el id de su
 * propia ficha. La otra mitad, que RLS conceda ambas cosas, depende de las
 * politicas de 0007 y 0009 y de que 0030 este aplicada: no se puede comprobar
 * desde aqui y queda declarada como no verificada.
 */
test('es_staff y ficha vinculada a la vez: lee todas las reservas y guarda el horario de su ficha', async ({ page }) => {
  const hoy = fechaEnChile(new Date())
  const base = await simularBase(page, [
    reserva(MIA, hoy, ['10:00', '11:00'], 'Valentina Rojas'),
    reserva(OTRA, hoy, ['12:00', '13:00'], 'Camila Fuentes'),
  ])

  await simularSesion(page, {
    id: PERSONAL,
    email: 'staff@nura.test',
    // Las dos marcas: quien dirige el estudio y ademas atiende.
    app_metadata: { es_staff: true, profesional_id: MIA },
    user_metadata: { nombre: 'Jefa', apellido: 'Nura' },
  })

  // Lee las reservas de todas, no solo las de su ficha.
  await page.goto('/admin/reservas')
  await expect(page.getByRole('heading', { name: 'Reservas', exact: true })).toBeVisible()
  await expect(page.getByText('Valentina Rojas')).toBeVisible()
  await expect(page.getByText('Camila Fuentes')).toBeVisible()
  expect(base.pedidasReservas.length).toBeGreaterThan(0)
  for (const url of base.pedidasReservas) {
    expect(url.searchParams.get('profesional_id')).toBeNull()
  }

  // Y ademas escribe el horario de su propia ficha, sin tener que elegirla.
  await page.goto('/profesional/disponibilidad')
  await expect(page.getByRole('heading', { name: 'Mi disponibilidad' })).toBeVisible()
  // Nada de «elige una ficha»: el vinculo esta declarado en `app_metadata`.
  await expect(page.getByText(/Tu cuenta no tiene ficha asignada/)).toHaveCount(0)

  await page.getByRole('button', { name: 'Guardar horario' }).click()
  await expect(page.getByRole('status')).toContainText('Horario guardado')
  expect(base.horariosGuardados).toHaveLength(1)
  const filas = base.horariosGuardados[0] as { profesional_id: number }[]
  expect(filas.length).toBeGreaterThan(0)
  for (const fila of filas) expect(fila.profesional_id).toBe(MIA)
})
