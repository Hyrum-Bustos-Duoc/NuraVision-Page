import { expect, test, type Page } from '@playwright/test'
import { simularTienda } from './fixtures/tienda'
import { abrirSeccion } from './fixtures/resultado'

/**
 * QA 2026-12-05: secciones desplegables del resultado («Recomendación de Diseño» y
 * «Análisis clínico») en un navegador real. Lo que jsdom no puede comprobar: que
 * `hidden` saque de verdad el contenido del arbol de accesibilidad y del orden de
 * tabulacion, y que los ids/aria-controls y los encabezados queden bien formados.
 */

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const FOTO = { name: 'mano.png', mimeType: 'image/png', buffer: PNG_1X1 }

const una = (dedo: string | null, mano: number | null) => ({
  dedo,
  mano,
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
  clinico: { estado: 'no_concluyente', motivo: 'modelo_no_entrenado', clase: null, confianza: null, alternativas: [], reporte: null },
})

const base = {
  estado: 'ok',
  motivo: null,
  forma_predominante: null,
  aviso: 'Observacion estetica orientativa.',
  modelo: { nombre: 'mediapipe-hand-landmarker', version: '0.2.0' },
  aviso_clinico: 'Señal orientativa para consultar con un profesional de la salud.',
  modelo_clinico: null,
}
const manoCompleta = {
  ...base,
  modo: 'mano_completa',
  manos: 1,
  unas: [una('indice', 1), una('medio', 1)],
  forma_unas: { estado: 'ok', motivo: null, forma: 'ovalada', confianza: 0.91 },
}
const primerPlano = { ...base, modo: 'primer_plano', manos: 0, unas: [una(null, null)] }

const recs = (recomendaciones: unknown[]) => ({
  estado: 'ok',
  base: 'forma',
  motivo_general: null,
  forma: 'ovalada',
  recomendaciones,
  aviso: 'Sugerencias orientativas.',
  version_reglas: '2026-12-01+abcdefabcdef',
})
const francesa = { categoria: 'francesa', frecuencia: 0.3, afinidad: 1.2, imagenes: 14, nombre: 'Francesa', descripcion: 'Desc.', fotos: [] }

async function analizar(page: Page, analisis: unknown, recomendaciones: unknown = recs([francesa])) {
  await page.route('**/vision/analizar', (route) => route.fulfill({ json: analisis }))
  await page.route(
    (url) => url.pathname === '/recomendaciones/diseno',
    (route) => route.fulfill({ json: recomendaciones }),
  )
  await simularTienda(page)
  await page.goto('/analisis-ia')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.locator('input[type=file]:not([capture])').setInputFiles(FOTO)
  await page.getByRole('button', { name: 'Analizar fotografía' }).click()
  await expect(page.getByRole('heading', { name: 'Tu orientación está lista' })).toBeVisible()
}

test('cerradas: el contenido no está en el árbol de accesibilidad ni se alcanza con Tab', async ({ page }) => {
  await analizar(page, manoCompleta)
  const diseno = page.getByRole('button', { name: 'Recomendación de Diseño' })
  const clinico = page.getByRole('button', { name: 'Análisis clínico' })

  // getByRole ignora lo oculto a la accesibilidad: con `hidden` no debe aparecer nada.
  await expect(page.getByRole('heading', { name: 'Recomendaciones de diseño' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ver reporte clínico' })).toHaveCount(0)
  await expect(page.getByTestId('forma-resumen')).toBeHidden()
  await expect(page.getByRole('img', { name: 'Tu fotografía con las uñas marcadas' })).toHaveCount(0)

  // Tab desde «Recomendación de Diseño» no entra en su panel cerrado.
  await diseno.focus()
  await page.keyboard.press('Tab')
  const enfocado = await page.evaluate(() => document.activeElement?.closest('[hidden]') === null)
  expect(enfocado).toBe(true)

  // Con teclado: Enter abre, el contenido aparece; Espacio cierra.
  await clinico.focus()
  await page.keyboard.press('Enter')
  await expect(clinico).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: 'Ver reporte clínico' })).toBeVisible()
  await page.keyboard.press('Space')
  await expect(clinico).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Ver reporte clínico' })).toHaveCount(0)
})

test('ids únicos, aria-controls apunta a un panel existente y ningún encabezado dentro de otro', async ({ page }) => {
  await analizar(page, manoCompleta)
  await abrirSeccion(page, 'Recomendación de Diseño')
  await abrirSeccion(page, 'Ver qué se analizó')
  await abrirSeccion(page, 'Análisis clínico')
  await page.getByRole('button', { name: 'Ver reporte clínico' }).click()

  const informe = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id)
    const duplicados = ids.filter((id, i) => ids.indexOf(id) !== i)
    const rotos = [...document.querySelectorAll('[aria-controls]')]
      .map((e) => e.getAttribute('aria-controls') ?? '')
      .filter((id) => !document.getElementById(id))
    const anidados = document.querySelectorAll(':is(h1,h2,h3,h4,h5,h6) :is(h1,h2,h3,h4,h5,h6)').length
    return { duplicados, rotos, anidados }
  })
  expect(informe).toEqual({ duplicados: [], rotos: [], anidados: 0 })
})

test('"Ver qué se analizó" llega cerrada; al abrir muestra la foto con recuadros, los recortes y la nota', async ({
  page,
}) => {
  await analizar(page, manoCompleta)
  const foto = page.getByAltText('Tu fotografía con las uñas marcadas')
  const recortes = page.getByAltText(/^Uña del dedo/)
  const nota = page.getByText('Los recuadros son una zona aproximada de cada uña.')

  await expect(foto).toBeHidden()
  await expect(recortes).toHaveCount(2)
  for (const r of await recortes.all()) await expect(r).toBeHidden()
  await expect(nota).toBeHidden()

  await abrirSeccion(page, 'Ver qué se analizó')
  await expect(foto).toBeVisible()
  await expect(page.locator('svg[viewBox="0 0 1 1"] polygon')).toHaveCount(2)
  for (const r of await recortes.all()) await expect(r).toBeVisible()
  await expect(nota).toBeVisible()
  // Abrirla no abre las otras dos.
  await expect(page.getByRole('button', { name: 'Recomendación de Diseño' })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Análisis clínico' })).toHaveAttribute('aria-expanded', 'false')

  await page.getByRole('button', { name: 'Ver qué se analizó' }).click()
  await expect(foto).toBeHidden()
  await expect(nota).toBeHidden()
})

test('primer plano: las tres secciones existen, cerradas, y al abrir dicen que no hay forma', async ({ page }) => {
  await analizar(page, primerPlano)
  await expect(page.getByRole('button', { name: 'Recomendación de Diseño' })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Análisis clínico' })).toHaveAttribute('aria-expanded', 'false')
  await abrirSeccion(page, 'Recomendación de Diseño')
  await expect(page.getByTestId('forma-resumen')).toContainText('No pudimos reconocer con seguridad')
  await abrirSeccion(page, 'Ver qué se analizó')
  await expect(page.getByAltText('Tu fotografía', { exact: true })).toBeVisible()
  await expect(page.locator('svg[viewBox="0 0 1 1"] polygon')).toHaveCount(0)
  await expect(page.getByTestId('forma-resumen')).toBeVisible()
})

test('0 recomendaciones en un ok: al abrir se ve el vacío, no un bloque en blanco', async ({ page }) => {
  await analizar(page, manoCompleta, recs([]))
  await abrirSeccion(page, 'Recomendación de Diseño')
  await expect(page.getByTestId('recomendaciones')).toContainText('Todavía no tenemos recomendaciones de diseño.')
})
