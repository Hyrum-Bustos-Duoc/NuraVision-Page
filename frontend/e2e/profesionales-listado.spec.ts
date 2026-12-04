import { expect, test, type Page } from '@playwright/test'

/**
 * Listado publico de profesionales sin boton «Reservar»
 * (rama fix/profesionales-sin-reservar) y el camino que SI conserva la
 * preseleccion de profesional: la ficha individual.
 *
 * Toda la API de Supabase va simulada: estas pruebas solo leen, pero el
 * escenario necesita un profesional que NO realice un servicio concreto, y eso
 * no se puede garantizar contra una base real.
 */

const profesional = (id: number, nombre: string) => ({
  id,
  nombre,
  especialidad: 'Manicurista',
  avatar_url: null,
  activo: true,
  experiencia_anios: 0,
  biografia: null,
  categoria: null,
})

const PROFESIONALES = [profesional(1, 'Berenice'), profesional(2, 'Carolina')]

const servicio = (id: number, nombre: string) => ({
  id,
  nombre,
  categoria: 'Uñas',
  descripcion: `${nombre}.`,
  imagen_url: null,
  descripcion_larga: null,
  incluye: [],
  variantes: null,
  duracion_minutos: 60,
  duracion_bloques: 1,
  precio_base: 18000,
  activo: true,
  abono: 0,
})

const SERVICIOS = [servicio(1, 'Corte de Pelo'), servicio(2, 'Manicura Completa')]

/**
 * Berenice (1) realiza SOLO «Manicura Completa»; «Corte de Pelo» lo realiza
 * solo Carolina (2). Es el cruce que hace falta para el ultimo caso.
 */
const VINCULOS = [
  { profesional_id: 2, servicio_id: 1 },
  { profesional_id: 1, servicio_id: 2 },
]

/** Horario solo de Berenice: Carolina queda deliberadamente sin horas. */
const DISPONIBILIDAD = [1, 2, 3, 4, 5, 6].map((d) => ({
  id: d,
  profesional_id: 1,
  dia_semana: d,
  hora_inicio: '10:00:00',
  hora_fin: '18:00:00',
  activo: true,
  bloques_bloqueados: [],
}))

async function simularApi(page: Page) {
  await page.route('**/rest/v1/**', (route) => {
    const peticion = route.request()
    if (peticion.method() !== 'GET' && peticion.method() !== 'HEAD') {
      return route.fulfill({ status: 405, json: { message: 'no simulado' } })
    }

    const url = new URL(peticion.url())
    const tabla = url.pathname.split('/').pop()
    const eqNum = (columna: string) => {
      const valor = url.searchParams.get(columna)
      return valor?.startsWith('eq.') ? Number(valor.slice(3)) : null
    }
    const inNums = (columna: string) => {
      const valor = url.searchParams.get(columna)
      return valor?.startsWith('in.(') ? valor.slice(4, -1).split(',').map(Number) : null
    }
    const coincide = (id: number, columna: string) => {
      const uno = eqNum(columna)
      const varios = inNums(columna)
      return (uno === null || id === uno) && (varios === null || varios.includes(id))
    }

    if (tabla === 'profesionales') {
      return route.fulfill({ json: PROFESIONALES.filter((p) => coincide(p.id, 'id')) })
    }
    if (tabla === 'servicios') {
      return route.fulfill({ json: SERVICIOS.filter((s) => coincide(s.id, 'id')) })
    }
    if (tabla === 'profesional_servicios') {
      return route.fulfill({
        json: VINCULOS.filter(
          (v) => coincide(v.servicio_id, 'servicio_id') && coincide(v.profesional_id, 'profesional_id'),
        ),
      })
    }
    if (tabla === 'disponibilidad') {
      return route.fulfill({ json: DISPONIBILIDAD.filter((d) => coincide(d.profesional_id, 'profesional_id')) })
    }
    if (tabla === 'contenido_sitio') {
      return route.fulfill({ json: [{ datos: {}, actualizado_en: '2026-10-01T12:00:00Z' }] })
    }
    return route.fulfill({ json: [] })
  })
}

const tarjeta = (page: Page, nombre: string) =>
  page.getByRole('main').locator('div.card-hover').filter({ hasText: nombre })

test.use({ timezoneId: 'America/Santiago', locale: 'es-CL' })

test('la tarjeta del listado no ofrece reservar y deja «Ver perfil» como unica salida', async ({ page }) => {
  await simularApi(page)
  await page.goto('/profesionales')

  const principal = page.getByRole('main')
  await expect(principal.getByRole('heading', { name: 'Profesionales', level: 1 })).toBeVisible()
  await expect(principal.getByRole('link', { name: 'Ver perfil' })).toHaveCount(2)

  // El «Reservar» de la cabecera y del pie siguen existiendo: lo que no debe
  // haber es ninguna accion de reserva DENTRO del listado.
  await expect(principal.getByRole('button', { name: /reservar/i })).toHaveCount(0)
  await expect(principal.getByRole('link', { name: /reservar/i })).toHaveCount(0)

  // Carolina no tiene horario cargado: el hueco se rellena con el aviso.
  await expect(tarjeta(page, 'Carolina').getByText('Sin horas disponibles')).toBeVisible()
  await expect(tarjeta(page, 'Berenice').getByText('Sin horas disponibles')).toHaveCount(0)

  await principal.getByRole('link', { name: 'Ver perfil' }).first().click()
  await expect(page).toHaveURL(/\/profesionales\/\d+$/)
})

test('pasar por el listado no preselecciona profesional en /reservar', async ({ page }) => {
  await simularApi(page)
  await page.goto('/profesionales')
  await expect(page.getByRole('main').getByRole('link', { name: 'Ver perfil' }).first()).toBeVisible()

  await page.getByRole('banner').getByRole('link', { name: 'Reservar', exact: true }).first().click()

  // Sin borrador: el asistente empieza por el servicio, no por la fecha.
  await expect(page.getByRole('heading', { name: '¿Qué servicio quieres?' })).toBeVisible()
  await expect(page.getByText('Explora el catálogo y elige el que prefieras.')).toBeVisible()
})

test('la tarjeta no deja hueco ni desborde tras quitar el boton, en escritorio y en movil', async ({
  page,
}) => {
  await simularApi(page)

  for (const ancho of [1280, 375]) {
    await page.setViewportSize({ width: ancho, height: 900 })
    await page.goto('/profesionales')

    const card = tarjeta(page, 'Berenice')
    await expect(card).toBeVisible()
    const caja = (await card.boundingBox())!
    const titulo = (await card.getByRole('heading', { name: 'Berenice' }).boundingBox())!
    const enlace = (await card.getByRole('link', { name: 'Ver perfil' }).boundingBox())!

    // El enlace arranca en la misma columna que el nombre: sin el flex padre no
    // debe haber quedado centrado ni estirado a todo el ancho.
    expect(Math.round(enlace.x)).toBe(Math.round(titulo.x))
    expect(enlace.width).toBeLessThan(caja.width / 2)

    // Entre el enlace y el borde inferior solo esta el padding de la tarjeta
    // (p-6 = 24 px). Un margen mayor seria el hueco que dejo el boton.
    // El tope es 36 y no 32: el enlace se agrando a objetivo tactil de 44 px y
    // eso mueve unos px el reparto vertical de la tarjeta. Pesa mas el tamaño
    // tactil que ajustar este margen al pixel; un hueco real de boton seria
    // bastante mayor que 36.
    const bajoElEnlace = caja.y + caja.height - (enlace.y + enlace.height)
    expect(bajoElEnlace).toBeGreaterThanOrEqual(23)
    expect(bajoElEnlace).toBeLessThanOrEqual(36)

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho)
  }
})

/** Ficha -> «Ver agenda»: deja el borrador con SOLO el profesional. */
async function desdeLaFichaDeBerenice(page: Page) {
  await simularApi(page)
  await page.goto('/profesionales/1')
  await page.getByRole('button', { name: 'Ver agenda', exact: true }).click()
  await expect(page).toHaveURL(/\/reservar$/)
  await expect(page.getByRole('heading', { name: '¿Qué servicio quieres?' })).toBeVisible()
}

/**
 * Los dos casos siguientes cubrian fallos conocidos y estaban marcados
 * `test.fail`. Se arreglaron en `fix/flujo-reserva-profesional`, asi que ahora
 * son tests normales: si alguien rompe el filtro, estos se ponen rojos.
 */

test('el paso de servicio anuncia al profesional que llega preseleccionado', async ({ page }) => {
  await desdeLaFichaDeBerenice(page)
  await expect(page.getByText(/Servicios que realiza/)).toBeVisible()
  await expect(page.getByText(/Berenice/)).toBeVisible()
})

/**
 * El callejon sin salida se cierra por PREVENCION: con Berenice
 * preseleccionada, el catalogo solo ofrece lo que ella realiza, asi que ya no
 * se puede elegir un servicio incompatible desde esta ruta.
 *
 * Antes «Corte de Pelo» aparecia y elegirlo dejaba /reservar sin nada que
 * pintar: solo el indicador de pasos, sin h1 ni salida.
 */
test('con un profesional preseleccionado el catalogo solo ofrece lo que esa persona realiza', async ({
  page,
}) => {
  await desdeLaFichaDeBerenice(page)

  // Berenice solo realiza «Manicura Completa»; «Corte de Pelo» lo hace Carolina.
  await expect(page.getByRole('button', { name: /Manicura Completa/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Corte de Pelo/ })).toHaveCount(0)
})

/**
 * Y la red de seguridad: elegido el servicio que si realiza, el asistente
 * avanza con normalidad y pinta algo en cada paso. Es la comprobacion de que
 * la deteccion de incompatibilidad no se activa cuando NO hay incompatibilidad
 * —el riesgo del arreglo era mandar a todo el mundo al paso de profesional.
 */
test('elegido un servicio que si realiza, el asistente avanza y pinta el paso', async ({ page }) => {
  await desdeLaFichaDeBerenice(page)
  await page.getByRole('button', { name: /Manicura Completa/ }).click()

  // Nunca se queda solo el indicador de pasos: siempre hay un h1 en el cuerpo.
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
})
