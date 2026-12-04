import { expect, test, type Page } from '@playwright/test'

/**
 * T13 (nv-qa) de mejoras-visuales-cliente-2026-12: el encuadre guardado se
 * respeta en las superficies del sitio, el hover lo multiplica y un valor
 * invalido no rompe nada. Toda la API va simulada (solo GET); no depende de que
 * 0024 este aplicada en ninguna base.
 */

const FOTO = '/tutorial-foto-mano.webp'
const ENCUADRE = { x: 20, y: 80, zoom: 2 }

const servicio = (id: number, nombre: string, imagen_encuadre: unknown) => ({
  id,
  nombre,
  categoria: 'Uñas',
  descripcion: `${nombre}.`,
  imagen_url: FOTO,
  imagen_encuadre,
  descripcion_larga: null,
  incluye: [],
  variantes: null,
  duracion_minutos: 60,
  duracion_bloques: 1,
  precio_base: 18000,
  activo: true,
  abono: 0,
})

async function simularApi(page: Page, contenido: unknown = {}) {
  const servicios = [
    servicio(1, 'Manicura Encuadrada', ENCUADRE),
    // Valores sucios que la base (sin check) o un borrador podrian traer.
    servicio(2, 'Manicura Sucia', { x: 'a', y: 50, zoom: 9 }),
  ]
  await page.route('**/rest/v1/**', (route) => {
    const peticion = route.request()
    if (peticion.method() !== 'GET' && peticion.method() !== 'HEAD') {
      return route.fulfill({ status: 405, json: { message: 'no simulado' } })
    }
    const url = new URL(peticion.url())
    const tabla = url.pathname.split('/').pop()
    const id = url.searchParams.get('id')
    if (tabla === 'servicios') {
      const filtrados = id?.startsWith('eq.') ? servicios.filter((s) => s.id === Number(id.slice(3))) : servicios
      return route.fulfill({ json: filtrados })
    }
    if (tabla === 'contenido_sitio') {
      return route.fulfill({ json: [{ datos: contenido, actualizado_en: '2026-12-03T12:00:00Z' }] })
    }
    return route.fulfill({ json: [] })
  })
}

function erroresDeConsola(page: Page) {
  const errores: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errores.push(m.text())
  })
  page.on('pageerror', (e) => errores.push(e.message))
  return errores
}

test('listado: el encuadre se aplica y el hover multiplica el zoom (2 x 1.04) sin mover el punto focal', async ({ page }) => {
  await simularApi(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/servicios')
  const img = page.getByRole('img', { name: 'Manicura Encuadrada' })
  await expect(img).toBeVisible()
  await expect(img).toHaveCSS('object-position', '20% 80%')
  await expect(img).toHaveCSS('transform-origin', /.+/)
  await expect(img).toHaveCSS('scale', '2')

  const origenAntes = await img.evaluate((el) => getComputedStyle(el).transformOrigin)
  await img.hover()
  // transition de 0.6 s: se espera al valor final del transform.
  await expect.poll(() => img.evaluate((el) => getComputedStyle(el).transform)).toBe('matrix(1.04, 0, 0, 1.04, 0, 0)')
  await expect(img).toHaveCSS('scale', '2')
  expect(await img.evaluate((el) => getComputedStyle(el).transformOrigin)).toBe(origenAntes)

  // La foto ampliada no se sale de su tarjeta: el contenedor recorta.
  const recorta = await img.evaluate((el) => getComputedStyle(el.parentElement!).overflow)
  expect(recorta).toBe('hidden')
})

test('ficha de servicio: mismo estilo de encuadre que el listado', async ({ page }) => {
  await simularApi(page)
  await page.goto('/servicios/1')
  const img = page.getByRole('main').getByRole('img', { name: 'Manicura Encuadrada' }).first()
  await expect(img).toHaveCSS('object-position', '20% 80%')
  await expect(img).toHaveCSS('scale', '2')
})

test('encuadre invalido en una fila: foto centrada, sin zoom y sin errores de consola', async ({ page }) => {
  const errores = erroresDeConsola(page)
  await simularApi(page)
  await page.goto('/servicios/2')
  const img = page.getByRole('main').getByRole('img', { name: 'Manicura Sucia' }).first()
  await expect(img).toBeVisible()
  await expect(img).toHaveCSS('object-position', '50% 50%')
  await expect(img).toHaveCSS('scale', 'none')
  expect(errores).toEqual([])
})

test('contenido: encuadre de login {"x":"a"} cae a centrado sin errores de consola', async ({ page }) => {
  const errores = erroresDeConsola(page)
  await simularApi(page, { encuadres: { login: { x: 'a' } } })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/login')
  const foto = page.locator('.md\\:h-screen img').first()
  await expect(foto).toBeVisible()
  await expect(foto).toHaveCSS('scale', 'none')
  expect(errores).toEqual([])
})
