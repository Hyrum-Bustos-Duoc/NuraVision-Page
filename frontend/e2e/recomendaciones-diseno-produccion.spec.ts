import { expect, test, type Page, type Route } from '@playwright/test'
import { simularTienda } from './fixtures/tienda'
import { abrirSeccion } from './fixtures/resultado'

/**
 * QA de R2 (tarea 7.2 de recomendaciones-diseno-unas) sobre el BUILD DE PRODUCCION.
 *
 * En dev StrictMode ejecuta el efecto dos veces y salen dos peticiones; aqui se
 * comprueba lo que ve la clienta: una sola. Por eso estos tests se saltan si la
 * pagina la sirve el dev server de Vite. Para correrlos:
 *
 *   VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=x npx vite build --outDir /tmp/x
 *   npx vite preview --outDir /tmp/x --port 5199 --strictPort &
 *   E2E_BASE_URL=http://127.0.0.1:5199 npx playwright test recomendaciones-diseno-produccion
 */

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const FOTO = { name: 'mano.png', mimeType: 'image/png', buffer: PNG_1X1 }
const CORS = { 'access-control-allow-origin': '*' }
const HOST_FOTOS = 'https://fotos.nv.test'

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

const analisisOk = (formaUnas: unknown) => ({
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
  forma_unas: formaUnas,
})

const analisisNoConcluyente = {
  estado: 'no_concluyente',
  motivo: 'sin_mano',
  modo: null,
  manos: 0,
  unas: [],
  forma_predominante: null,
  aviso: 'Observacion estetica orientativa.',
  modelo: { nombre: 'mediapipe-hand-landmarker', version: '0.2.0' },
  aviso_clinico: 'x',
  modelo_clinico: null,
}

const formaOk = (forma: string) => ({ estado: 'ok', motivo: null, forma, confianza: 0.91 })

const rec = (nombre: string, nFotos = 0) => ({
  categoria: 'francesa',
  frecuencia: 0.31,
  afinidad: 1.2,
  imagenes: 14,
  nombre,
  descripcion: `Descripción de ${nombre}.`,
  fotos: Array.from({ length: nFotos }, (_, i) => ({
    sha256: String(i).repeat(64).slice(0, 64),
    url: `${HOST_FOTOS}/${nombre}/${i}.jpg`,
  })),
})

const okForma = (forma: string, nombres: string[]) => ({
  estado: 'ok',
  base: 'forma',
  motivo_general: null,
  forma,
  recomendaciones: nombres.map((n) => rec(n, 3)),
  aviso: 'Sugerencias orientativas.',
  version_reglas: 'v',
})

const esRecomendaciones = (url: string) => new URL(url).pathname === '/recomendaciones/diseno'
const bloque = (page: Page) => page.getByTestId('recomendaciones')

async function saltarSiDev(page: Page) {
  await page.goto('/analisis-ia')
  const dev = await page.evaluate(() => !!document.querySelector('script[src*="@vite/client"]'))
  test.skip(dev, 'Solo build de produccion: en dev StrictMode duplica la peticion a proposito')
}

async function analizar(page: Page) {
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.locator('input[type=file]:not([capture])').setInputFiles(FOTO)
  await page.getByRole('button', { name: 'Analizar fotografía' }).click()
}

async function almacenamiento(page: Page) {
  const web = await page.evaluate(() => ({
    local: Object.entries(localStorage),
    session: Object.entries(sessionStorage),
    cookie: document.cookie,
  }))
  const cookies = await page.context().cookies()
  return JSON.stringify({ ...web, cookies })
}

test.describe('Recomendaciones de diseño en producción', () => {
  test.beforeEach(async ({ page }) => {
    await simularTienda(page)
    await page.route(`${HOST_FOTOS}/**`, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }))
  })

  test('una sola petición enviada por análisis, y abrir/cerrar el reporte no pide otra', async ({ page }) => {
    const enviadas: string[] = []
    page.on('request', (r) => {
      if (esRecomendaciones(r.url())) enviadas.push(r.url())
    })
    await page.route('**/vision/analizar', (r) => r.fulfill({ json: analisisOk(formaOk('cuadrada')), headers: CORS }))
    await page.route(
      (u) => esRecomendaciones(u.toString()),
      (r) => r.fulfill({ json: okForma('cuadrada', ['Francesa', 'Glitter']), headers: CORS }),
    )
    await saltarSiDev(page)
    const antes = await almacenamiento(page)
    await analizar(page)
    await abrirSeccion(page, 'Recomendación de Diseño')

    await expect(bloque(page).getByTestId('linea-base')).toHaveText('Diseños frecuentes para uñas cuadradas')
    await abrirSeccion(page, 'Análisis clínico')
    const boton = page.getByRole('button', { name: 'Ver reporte clínico' })
    await boton.click()
    await boton.click()
    const diseno = page.getByRole('button', { name: 'Recomendación de Diseño' })
    await diseno.click()
    await diseno.click()
    await page.getByRole('button', { name: /Ver más ejemplos/ }).first().click()
    await page.waitForTimeout(1000)
    expect(enviadas).toHaveLength(1)
    expect(new URL(enviadas[0]).search).toBe('?forma=cuadrada')

    // Nada del bloque se persiste.
    const despues = await almacenamiento(page)
    expect(despues).toBe(antes)
    expect(despues).not.toContain('Francesa')
    expect(despues).not.toContain(HOST_FOTOS)
  })

  test('no concluyente: ninguna petición ni bloque', async ({ page }) => {
    const enviadas: string[] = []
    page.on('request', (r) => {
      if (esRecomendaciones(r.url())) enviadas.push(r.url())
    })
    await page.route('**/vision/analizar', (r) => r.fulfill({ json: analisisNoConcluyente, headers: CORS }))
    await saltarSiDev(page)
    await analizar(page)
    await expect(page.getByRole('alert')).toBeVisible()
    await page.waitForTimeout(1000)
    await expect(bloque(page)).toHaveCount(0)
    expect(enviadas).toHaveLength(0)
  })

  test('foto nueva con la petición en curso: la respuesta vieja no se pinta y la nueva sí', async ({ page }) => {
    const enviadas: string[] = []
    page.on('request', (r) => {
      if (esRecomendaciones(r.url())) enviadas.push(r.url())
    })
    let analisis = analisisOk(formaOk('cuadrada'))
    await page.route('**/vision/analizar', (r) => r.fulfill({ json: analisis, headers: CORS }))

    let soltarVieja: () => void = () => {}
    const vieja = new Promise<void>((res) => (soltarVieja = res))
    await page.route(
      (u) => esRecomendaciones(u.toString()),
      async (r: Route) => {
        const forma = new URL(r.request().url()).searchParams.get('forma')
        if (forma === 'cuadrada') {
          await vieja
          // La peticion pudo abortarse: fulfill de una abortada lanza.
          await r.fulfill({ json: okForma('cuadrada', ['VIEJA']), headers: CORS }).catch(() => {})
          return
        }
        await r.fulfill({ json: okForma('ovalada', ['Nueva']), headers: CORS })
      },
    )
    await saltarSiDev(page)
    await analizar(page)
    await abrirSeccion(page, 'Recomendación de Diseño')
    await expect(bloque(page).getByText('Cargando recomendaciones…')).toBeVisible()

    analisis = analisisOk(formaOk('ovalada'))
    await page.getByRole('button', { name: 'Analizar otra foto' }).click()
    await analizar(page)
    // El analisis nuevo llega con la seccion cerrada otra vez.
    await abrirSeccion(page, 'Recomendación de Diseño')
    await expect(bloque(page).getByTestId('linea-base')).toHaveText('Diseños frecuentes para uñas ovaladas')

    soltarVieja()
    await page.waitForTimeout(1000)
    await expect(bloque(page).getByTestId('linea-base')).toHaveText('Diseños frecuentes para uñas ovaladas')
    await expect(bloque(page)).not.toContainText('VIEJA')
    expect(enviadas.map((u) => new URL(u).search)).toEqual(['?forma=cuadrada', '?forma=ovalada'])
  })

  test('la API no responde: a los 10 s error con Reintentar, y el resto de la pantalla sigue', async ({ page }) => {
    test.setTimeout(30_000)
    await page.route('**/vision/analizar', (r) => r.fulfill({ json: analisisOk(null), headers: CORS }))
    await page.route(
      (u) => esRecomendaciones(u.toString()),
      () => {
        /* nunca responde */
      },
    )
    await saltarSiDev(page)
    await analizar(page)
    await abrirSeccion(page, 'Recomendación de Diseño')
    await expect(bloque(page).getByText('Cargando recomendaciones…')).toBeVisible()
    await expect(bloque(page).getByText('No pudimos cargar las recomendaciones.')).toBeVisible({ timeout: 13_000 })
    await expect(bloque(page).getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await abrirSeccion(page, 'Análisis clínico')
    await expect(page.getByRole('button', { name: 'Ver reporte clínico' })).toBeVisible()
  })

  test('forma_unas roto en el análisis (ok con confianza fuera de rango): va sin forma', async ({ page }) => {
    const enviadas: string[] = []
    page.on('request', (r) => {
      if (esRecomendaciones(r.url())) enviadas.push(r.url())
    })
    await page.route('**/vision/analizar', (r) =>
      r.fulfill({ json: analisisOk({ estado: 'ok', motivo: null, forma: 'ovalada', confianza: 1.5 }), headers: CORS }),
    )
    await page.route(
      (u) => esRecomendaciones(u.toString()),
      (r) => r.fulfill({ json: { estado: 'sin_datos', base: null, motivo_general: null, forma: null, recomendaciones: [], aviso: 'x', version_reglas: null }, headers: CORS }),
    )
    await saltarSiDev(page)
    await analizar(page)
    await expect(bloque(page)).toContainText('Todavía no tenemos recomendaciones de diseño.')
    await expect(page.getByTestId('forma-resumen')).toContainText('No pudimos reconocer')
    expect(enviadas.map((u) => new URL(u).search)).toEqual([''])
  })
})
