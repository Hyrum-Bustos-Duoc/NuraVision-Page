import { expect, test, type Page, type Route } from '@playwright/test'
import { simularTienda } from './fixtures/tienda'
import { abrirSeccion } from './fixtures/resultado'

/**
 * Bloque de recomendaciones de diseno (openspec/changes/recomendaciones-diseno-unas,
 * tarea 6.6). POST /vision/analizar, GET /recomendaciones/diseno y las fotos firmadas
 * se simulan con page.route: aqui se prueba la pantalla, no el servicio ni Storage.
 */

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const FOTO = { name: 'mano.png', mimeType: 'image/png', buffer: PNG_1X1 }
const HOST_FOTOS = 'https://fotos.nv.test'

const LINEA_GENERAL = 'Estos son los diseños más frecuentes en general.'
const LINEA_SIN_FORMA = `No pudimos reconocer con seguridad la forma de tus uñas. ${LINEA_GENERAL}`
const ERROR = 'No pudimos cargar las recomendaciones.'
const SIN_DATOS = 'Todavía no tenemos recomendaciones de diseño.'

type FormaUnas = Record<string, unknown> | null | undefined

const una = (dedo: string) => ({
  dedo,
  mano: 1,
  esquinas: [
    [0.2, 0.2],
    [0.4, 0.2],
    [0.4, 0.4],
    [0.2, 0.4],
  ],
  recorte: `data:image/png;base64,${PNG_1X1.toString('base64')}`,
  forma: null,
  aspecto: null,
  punta: null,
  forma_fiable: false,
  contorno: [],
  calidad: { brillo: 128, lado_origen: 400 },
})

/** `formaUnas === undefined` simula una API anterior que no manda el campo. */
const analisisOk = (formaUnas: FormaUnas) => ({
  estado: 'ok',
  motivo: null,
  modo: 'mano_completa',
  manos: 1,
  unas: [una('indice'), una('medio')],
  forma_predominante: null,
  aviso: 'Observacion estetica orientativa.',
  modelo: { nombre: 'mediapipe-hand-landmarker', version: '0.2.0' },
  aviso_clinico: 'Señal orientativa para consultar con un profesional de la salud.',
  modelo_clinico: null,
  ...(formaUnas === undefined ? {} : { forma_unas: formaUnas }),
})

const formaOk = (forma: string) => ({ estado: 'ok', motivo: null, forma, confianza: 0.91 })
const formaNc = (motivo: string) => ({ estado: 'no_concluyente', motivo, forma: null, confianza: null })

const fotos = (categoria: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({
    sha256: `${categoria}${i}`.padEnd(64, '0').replace(/[^0-9a-f]/g, 'a'),
    url: `${HOST_FOTOS}/${categoria}/${i}.jpg`,
  }))

const rec = (categoria: string, nombre: string, nFotos = 0) => ({
  categoria,
  frecuencia: 0.31,
  afinidad: 1.2,
  imagenes: 14,
  nombre,
  descripcion: `Descripción de ${nombre}.`,
  fotos: fotos(categoria, nFotos),
})

const AVISO = 'Sugerencias orientativas según los diseños más frecuentes en publicaciones de uñas.'

const okForma = (forma: string, recomendaciones = [rec('francesa', 'Francesa'), rec('glitter', 'Glitter')]) => ({
  estado: 'ok',
  base: 'forma',
  motivo_general: null,
  forma,
  recomendaciones,
  aviso: AVISO,
  version_reglas: '2026-12-01+abcdefabcdef',
})

const okGeneral = (motivo: 'sin_forma' | 'pocos_datos_forma', forma: string | null) => ({
  ...okForma('x', [rec('color_solido', 'Color sólido'), rec('degradado', 'Degradado')]),
  base: 'general',
  motivo_general: motivo,
  forma,
})

const sinDatos = {
  estado: 'sin_datos',
  base: null,
  motivo_general: null,
  forma: null,
  recomendaciones: [],
  aviso: AVISO,
  version_reglas: null,
}

type Respuesta = { status: number; json: unknown }

/**
 * Simula el servicio. GET /recomendaciones/diseno responde `respuesta` hasta que el
 * test la cambie con `responder` (p. ej. antes de pulsar «Reintentar»). Las fotos
 * responden un PNG, salvo las rutas de `fotosRotas`, que responden 403 (URL firmada
 * caducada).
 *
 * `pedidas` son las peticiones que terminaron, no las enviadas: el dev server monta
 * la app en StrictMode, que en desarrollo ejecuta el efecto dos veces y aborta la
 * primera peticion en la limpieza. En produccion sale una sola. Lo que se comprueba
 * es que la pantalla consume una sola respuesta por analisis. `enviadas` cuenta todas.
 */
async function simular(page: Page, analisis: unknown, respuesta: Respuesta, fotosRotas: string[] = []) {
  let actual = respuesta
  const pedidas: URL[] = []
  const enviadas: URL[] = []
  const imagenes: string[] = []
  const esRecomendaciones = (url: string) => new URL(url).pathname === '/recomendaciones/diseno'
  page.on('requestfinished', (r) => {
    if (esRecomendaciones(r.url())) pedidas.push(new URL(r.url()))
  })
  await page.route('**/vision/analizar', (route) => route.fulfill({ json: analisis }))
  await page.route(
    (url) => url.pathname === '/recomendaciones/diseno',
    (route: Route) => {
      enviadas.push(new URL(route.request().url()))
      return route.fulfill({ status: actual.status, json: actual.json })
    },
  )
  await page.route(`${HOST_FOTOS}/**`, (route) => {
    const ruta = new URL(route.request().url()).pathname
    imagenes.push(ruta)
    return fotosRotas.includes(ruta)
      ? route.fulfill({ status: 403, body: '' })
      : route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 })
  })
  await simularTienda(page)
  await page.goto('/analisis-ia')
  await page.getByRole('button', { name: 'Continuar' }).click()
  // El input de la camara (capture) tambien es type=file: se usa el del selector.
  await page.locator('input[type=file]:not([capture])').setInputFiles(FOTO)
  await page.getByRole('button', { name: 'Analizar fotografía' }).click()
  return {
    pedidas,
    enviadas,
    imagenes,
    responder: (r: Respuesta) => {
      actual = r
    },
  }
}

const bloque = (page: Page) => page.getByTestId('recomendaciones')
const categorias = (page: Page) => page.getByTestId('categoria-diseno')

/** El bloque va antes del detalle de unas y del boton del reporte clinico en el DOM. */
async function bloqueVaPrimero(page: Page) {
  const antes = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="recomendaciones"]')
    const detalle = document.querySelector('img[alt^="Uña del dedo"]')
    const boton = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes('Ver reporte clínico'))
    const sigue = (otro: Element | null | undefined) =>
      !!b && !!otro && !!(b.compareDocumentPosition(otro) & Node.DOCUMENT_POSITION_FOLLOWING)
    return sigue(detalle) && sigue(boton)
  })
  expect(antes).toBe(true)
}

test.describe('Recomendaciones de diseño', () => {
  test('base forma: una sola petición con forma, sin interacción, antes del detalle y del reporte clínico', async ({
    page,
  }) => {
    const { pedidas } = await simular(page, analisisOk(formaOk('cuadrada')), { status: 200, json: okForma('cuadrada') })
    await abrirSeccion(page, 'Recomendación de Diseño')

    await expect(bloque(page).getByTestId('linea-base')).toHaveText('Diseños frecuentes para uñas cuadradas')
    await expect(bloque(page)).toContainText(AVISO)
    await expect(categorias(page).getByRole('heading')).toHaveText(['Francesa', 'Glitter'])
    // frecuencia, afinidad e imagenes nunca se pintan.
    await expect(bloque(page)).not.toContainText(/\d/)
    await bloqueVaPrimero(page)

    // Abrir y cerrar las secciones y el reporte clinico no vuelve a pedir ni mezcla textos.
    await abrirSeccion(page, 'Análisis clínico')
    const boton = page.getByRole('button', { name: 'Ver reporte clínico' })
    await boton.click()
    await boton.click()
    const diseno = page.getByRole('button', { name: 'Recomendación de Diseño' })
    await diseno.click()
    await diseno.click()
    await expect(categorias(page)).toHaveCount(2)
    await expect(bloque(page)).not.toContainText('profesional de la salud')
    await expect.poll(() => pedidas.map((u) => [...u.searchParams])).toEqual([[['forma', 'cuadrada']]])
  })

  test('general por sin_forma: sin forma_unas la petición va sin forma', async ({ page }) => {
    const { pedidas } = await simular(page, analisisOk(undefined), { status: 200, json: okGeneral('sin_forma', null) })
    await abrirSeccion(page, 'Recomendación de Diseño')

    await expect(bloque(page).getByTestId('linea-base')).toHaveText(LINEA_SIN_FORMA)
    await expect(categorias(page).getByRole('heading')).toHaveText(['Color sólido', 'Degradado'])
    await expect.poll(() => pedidas.map((u) => [...u.searchParams])).toEqual([[]])
  })

  test('general por pocos_datos_forma', async ({ page }) => {
    const { pedidas } = await simular(page, analisisOk(formaOk('stiletto')), {
      status: 200,
      json: okGeneral('pocos_datos_forma', 'stiletto'),
    })

    await expect(bloque(page).getByTestId('linea-base')).toHaveText(
      `Aún tenemos pocos ejemplos de uñas stiletto. ${LINEA_GENERAL}`,
    )
    await expect(categorias(page)).toHaveCount(2)
    await expect.poll(() => pedidas.map((u) => [...u.searchParams])).toEqual([[['forma', 'stiletto']]])
  })

  for (const motivo of ['modelo_no_entrenado', 'clasificacion_fallida']) {
    test(`forma_unas ${motivo}: generales sin error ni Reintentar`, async ({ page }) => {
      const { pedidas } = await simular(page, analisisOk(formaNc(motivo)), {
        status: 200,
        json: okGeneral('sin_forma', null),
      })

      await expect(bloque(page).getByTestId('linea-base')).toHaveText(LINEA_SIN_FORMA)
      await expect(categorias(page)).toHaveCount(2)
      await expect(page.getByTestId('forma-resumen')).toContainText('No pudimos reconocer con seguridad')
      await expect(bloque(page)).not.toContainText(ERROR)
      await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0)
      await expect.poll(() => pedidas.map((u) => [...u.searchParams])).toEqual([[]])
    })
  }

  test('sin_datos: el texto de sin recomendaciones, sin aviso ni lista, y el resto de la pantalla sigue', async ({
    page,
  }) => {
    await simular(page, analisisOk(formaOk('ovalada')), { status: 200, json: sinDatos })
    await abrirSeccion(page, 'Recomendación de Diseño')

    await expect(bloque(page)).toContainText(SIN_DATOS)
    await expect(bloque(page)).not.toContainText(AVISO)
    await expect(categorias(page)).toHaveCount(0)
    await abrirSeccion(page, 'Análisis clínico')
    await expect(page.getByRole('button', { name: 'Ver reporte clínico' })).toBeVisible()
  })

  test('error 500 con Reintentar: pulsar envía una petición nueva y pinta las recomendaciones', async ({ page }) => {
    const { pedidas, responder } = await simular(page, analisisOk(formaOk('ovalada')), {
      status: 500,
      json: { detail: 'boom' },
    })
    await abrirSeccion(page, 'Recomendación de Diseño')

    await expect(bloque(page)).toContainText(ERROR)
    await expect(bloque(page)).not.toContainText(SIN_DATOS)
    await expect(page.getByTestId('forma-resumen')).toContainText('Ovalada')
    await expect.poll(() => pedidas.length).toBe(1)
    responder({ status: 200, json: okForma('ovalada') })
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(bloque(page).getByTestId('linea-base')).toHaveText('Diseños frecuentes para uñas ovaladas')
    await expect.poll(() => pedidas.length).toBe(2)
  })

  test('404 de una API antigua es error con Reintentar, no sin_datos', async ({ page }) => {
    const { pedidas, responder } = await simular(page, analisisOk(undefined), {
      status: 404,
      json: { detail: 'Not Found' },
    })
    await abrirSeccion(page, 'Recomendación de Diseño')

    await expect(bloque(page)).toContainText(ERROR)
    await expect(bloque(page)).not.toContainText(SIN_DATOS)
    responder({ status: 200, json: okGeneral('sin_forma', null) })
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(categorias(page)).toHaveCount(2)
    await expect.poll(() => pedidas.length).toBe(2)
  })

  test('análisis no concluyente: ni bloque ni petición', async ({ page }) => {
    const { enviadas } = await simular(
      page,
      { ...analisisOk(null), estado: 'no_concluyente', motivo: 'sin_mano', modo: null, manos: 0, unas: [] },
      { status: 200, json: okForma('ovalada') },
    )

    await expect(page.getByRole('alert')).toContainText('No encontramos una mano')
    await expect(bloque(page)).toHaveCount(0)
    // Margen para que una peticion tardia tuviera ocasion de salir.
    await page.waitForTimeout(500)
    expect(enviadas).toHaveLength(0)
  })

  test('galería con 6, 2 y 0 fotos: 2 visibles, el resto fuera del DOM y sin pedir hasta expandir', async ({
    page,
  }) => {
    const { imagenes } = await simular(page, analisisOk(formaOk('cuadrada')), {
      status: 200,
      json: okForma('cuadrada', [rec('francesa', 'Francesa', 6), rec('glitter', 'Glitter', 2), rec('cromado', 'Cromado', 0)]),
    })
    await abrirSeccion(page, 'Recomendación de Diseño')

    const [seis, dos, cero] = [categorias(page).nth(0), categorias(page).nth(1), categorias(page).nth(2)]
    await expect(seis.getByRole('img')).toHaveCount(2)
    await expect(seis.getByRole('img').first()).toHaveAttribute('alt', /Francesa/)
    await expect(dos.getByRole('img')).toHaveCount(2)
    await expect(cero.getByRole('img')).toHaveCount(0)
    await expect(cero).toContainText('Descripción de Cromado.')
    await expect(dos.getByRole('button')).toHaveCount(0)
    await expect(cero.getByRole('button')).toHaveCount(0)
    await expect.poll(() => imagenes.length).toBe(4)
    expect(imagenes.filter((r) => r.startsWith('/francesa/'))).toEqual(['/francesa/0.jpg', '/francesa/1.jpg'])

    // Sin filtrar por nombre: el texto cambia al expandir y el boton es el mismo.
    const boton = seis.getByRole('button')
    await expect(boton).toHaveText('Ver más ejemplos (4)')
    await expect(boton).toHaveAttribute('aria-expanded', 'false')
    // Operable con teclado, como el boton del reporte clinico.
    await boton.focus()
    await page.keyboard.press('Enter')
    await expect(seis.getByRole('img')).toHaveCount(6)
    await expect(boton).toHaveAttribute('aria-expanded', 'true')
    await expect(boton).toHaveText('Ver menos')
    await expect.poll(() => imagenes.filter((r) => r.startsWith('/francesa/')).length).toBe(6)

    await boton.click()
    await expect(seis.getByRole('img')).toHaveCount(2)
    await expect(boton).toHaveText('Ver más ejemplos (4)')
  })

  test('imagen 403: se oculta sin icono roto y las demás siguen visibles', async ({ page }) => {
    await simular(
      page,
      analisisOk(formaOk('cuadrada')),
      { status: 200, json: okForma('cuadrada', [rec('francesa', 'Francesa', 2)]) },
      ['/francesa/0.jpg'],
    )
    await abrirSeccion(page, 'Recomendación de Diseño')

    const imgs = categorias(page).first().getByRole('img')
    await expect(imgs).toHaveCount(1)
    await expect(imgs).toHaveAttribute('src', `${HOST_FOTOS}/francesa/1.jpg`)
    await expect(imgs).toBeVisible()
  })
})
