import { expect, test, type Page } from '@playwright/test'

/**
 * T13 (nv-qa) de mejoras-visuales-cliente-2026-12: rutas de cliente a 390 px
 * (tactil, sin hover) y 1440 px. Sin errores de consola, sin scroll horizontal
 * y controles con alto tactil >= 44 px en movil.
 *
 * API simulada y sin fotos, solo lectura. Los enlaces en linea dentro de un
 * parrafo quedan fuera de la medida tactil (excepcion "inline" de WCAG 2.5.8).
 */

const PROFESIONAL = {
  id: 1,
  nombre: 'Berenice',
  especialidad: 'Manicurista',
  avatar_url: null,
  activo: true,
  experiencia_anios: 0,
  biografia: null,
  categoria: null,
}
const SERVICIO = {
  id: 1,
  nombre: 'Manicura Completa',
  categoria: 'Uñas',
  descripcion: 'Manicura.',
  imagen_url: null,
  descripcion_larga: null,
  incluye: [],
  variantes: null,
  duracion_minutos: 60,
  duracion_bloques: 1,
  precio_base: 18000,
  activo: true,
  abono: 0,
}

async function simularApi(page: Page) {
  await page.route('**/rest/v1/**', (route) => {
    const peticion = route.request()
    if (peticion.method() !== 'GET' && peticion.method() !== 'HEAD') {
      return route.fulfill({ status: 405, json: { message: 'no simulado' } })
    }
    const tabla = new URL(peticion.url()).pathname.split('/').pop()
    if (tabla === 'profesionales') return route.fulfill({ json: [PROFESIONAL] })
    if (tabla === 'servicios') return route.fulfill({ json: [SERVICIO] })
    if (tabla === 'profesional_servicios') return route.fulfill({ json: [{ profesional_id: 1, servicio_id: 1 }] })
    if (tabla === 'contenido_sitio') return route.fulfill({ json: [{ datos: {}, actualizado_en: '2026-12-03T12:00:00Z' }] })
    return route.fulfill({ json: [] })
  })
}

const RUTAS = ['/', '/servicios', '/tienda', '/profesionales', '/analisis-ia', '/login']

const VIEWPORTS = [
  { nombre: 'movil-390', width: 390, height: 844, tactil: true },
  { nombre: 'escritorio-1440', width: 1440, height: 900, tactil: false },
]

for (const vp of VIEWPORTS) {
  test.describe(vp.nombre, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.tactil,
      isMobile: vp.tactil,
      timezoneId: 'America/Santiago',
      locale: 'es-CL',
    })

    for (const ruta of RUTAS) {
      test(`${ruta}: sin errores de consola ni scroll horizontal`, async ({ page }, info) => {
        const errores: string[] = []
        page.on('console', (m) => {
          if (m.type() === 'error') errores.push(m.text())
        })
        page.on('pageerror', (e) => errores.push(e.message))
        await simularApi(page)

        await page.goto(ruta, { waitUntil: 'domcontentloaded' })
        await expect(page.locator('#root > *').first()).toBeVisible()
        // Reveal monta al entrar en pantalla: se recorre la pagina entera.
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 300) {
            window.scrollTo(0, y)
            await new Promise((r) => setTimeout(r, 40))
          }
          window.scrollTo(0, 0)
        })
        await page.waitForTimeout(400)

        const anchoDoc = await page.evaluate(() => document.documentElement.scrollWidth)
        expect(anchoDoc, `${ruta} scrollWidth`).toBeLessThanOrEqual(vp.width)

        await page.screenshot({
          path: info.outputPath(`${vp.nombre}${ruta.replace(/\//g, '_') || '_inicio'}.png`),
          fullPage: true,
        })

        if (vp.tactil) {
          const chicos = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [role="button"]')]
              .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
              // Enlace en linea dentro de un texto: excepcion de WCAG 2.5.8.
              .filter((el) => !(el.tagName === 'A' && el.parentElement?.tagName === 'P'))
              .map((el) => ({ el, r: el.getBoundingClientRect() }))
              .filter(({ r }) => r.height < 44)
              .map(({ el, r }) => `${el.tagName} «${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30)}» ${Math.round(r.width)}x${Math.round(r.height)}`),
          )
          // Se adjunta siempre: el informe distingue "aplica" de "no aplica".
          await info.attach('targets-bajo-44px', { body: chicos.join('\n') || '(ninguno)', contentType: 'text/plain' })
          console.log(`[targets<44] ${ruta}\n  ${chicos.join('\n  ') || '(ninguno)'}`)
        }

        expect(errores, `${ruta} errores de consola`).toEqual([])
      })
    }
  })
}
