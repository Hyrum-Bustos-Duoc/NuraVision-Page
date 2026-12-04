import { expect, test, type Page } from '@playwright/test'
import productos from './fixtures/productos.json' with { type: 'json' }

/**
 * Escenarios de `openspec/changes/mejoras-visuales-cliente-2026-12/specs/interfaz-cliente/spec.md`.
 *
 * Toda la API va simulada y SIN fotos (avatar_url, imagen_url y los productos
 * del fixture vienen a null): es justo el caso que el cambio dice cubrir.
 * Escritura bloqueada (405): estas pruebas solo leen.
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
const PROFESIONALES = [profesional(1, 'Berenice'), profesional(2, 'Carolina Rojas')]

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
const VINCULOS = [
  { profesional_id: 1, servicio_id: 1 },
  { profesional_id: 1, servicio_id: 2 },
  { profesional_id: 2, servicio_id: 1 },
]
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
    const filtro = (columna: string): number[] | null => {
      const v = url.searchParams.get(columna)
      if (v?.startsWith('eq.')) return [Number(v.slice(3))]
      if (v?.startsWith('in.(')) return v.slice(4, -1).split(',').map(Number)
      return null
    }
    const pasa = (id: number, columna: string) => {
      const f = filtro(columna)
      return f === null || f.includes(id)
    }
    const slug = url.searchParams.get('slug')?.replace(/^eq\./, '')

    if (tabla === 'profesionales') return route.fulfill({ json: PROFESIONALES.filter((p) => pasa(p.id, 'id')) })
    if (tabla === 'servicios') return route.fulfill({ json: SERVICIOS.filter((s) => pasa(s.id, 'id')) })
    if (tabla === 'profesional_servicios') {
      return route.fulfill({
        json: VINCULOS.filter((v) => pasa(v.servicio_id, 'servicio_id') && pasa(v.profesional_id, 'profesional_id')),
      })
    }
    if (tabla === 'disponibilidad') {
      return route.fulfill({ json: DISPONIBILIDAD.filter((d) => pasa(d.profesional_id, 'profesional_id')) })
    }
    if (tabla === 'productos') return route.fulfill({ json: slug ? productos.filter((p) => p.slug === slug) : productos })
    if (tabla === 'contenido_sitio') {
      return route.fulfill({ json: [{ datos: {}, actualizado_en: '2026-10-01T12:00:00Z' }] })
    }
    return route.fulfill({ json: [] })
  })
}

const RUTAS_CLIENTE = [
  '/',
  '/servicios',
  '/servicios/1',
  '/profesionales',
  '/profesionales/1',
  '/tienda',
  `/tienda/${productos[0].slug}`,
  '/reservar',
  '/analisis-ia',
  '/login',
]

async function abrir(page: Page, ruta: string) {
  await page.goto(ruta, { waitUntil: 'domcontentloaded' })
  // Hay recursos de terceros (fotos de Unsplash) que pueden no terminar
  // nunca: se espera al contenido propio, no a `networkidle`.
  await expect(page.locator('#root > *').first()).toBeVisible()
  await page.waitForTimeout(800)
}

test.use({ timezoneId: 'America/Santiago', locale: 'es-CL' })

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000)
  await simularApi(page)
})

// ------------------------------------------------------------------ Footer

test.describe('Redes del footer', () => {
  test('Instagram abre la cuenta del estudio en pestaña nueva con noopener', async ({ page }) => {
    await abrir(page, '/')
    const ig = page.getByRole('contentinfo').getByRole('link', { name: /Instagram/ })
    await expect(ig).toHaveCount(1)
    // La spec escribe la URL con barra final; Instagram acepta ambas.
    await expect(ig).toHaveAttribute('href', /^https:\/\/www\.instagram\.com\/estudionura\.1\/?$/)
    await expect(ig).toHaveAttribute('target', '_blank')
    await expect(ig).toHaveAttribute('rel', /\bnoopener\b/)
  })

  // El enlace va abajo a la derecha, justo donde flota el boton de Nuria. Al
  // final de la pagina no queda scroll para destaparlo.
  for (const ancho of [1440, 768, 390]) {
    test(`con la pagina al final, clicar Instagram abre Instagram a ${ancho}px`, async ({ page, context }) => {
      await page.setViewportSize({ width: ancho, height: 800 })
      await abrir(page, '/servicios')
      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await page.waitForTimeout(300)
      }
      const ig = page.getByRole('contentinfo').getByRole('link', { name: /Instagram/ })
      const caja = (await ig.boundingBox())!
      const nueva = context.waitForEvent('page', { timeout: 3000 })
      await page.mouse.click(caja.x + caja.width / 2, caja.y + caja.height / 2)
      await nueva
      await expect(page.getByRole('dialog', { name: /Nuria/ })).toHaveCount(0)
    })
  }

  test('ninguna ruta de cliente menciona TikTok', async ({ page }) => {
    for (const ruta of RUTAS_CLIENTE) {
      await abrir(page, ruta)
      expect(await page.evaluate(() => /tiktok/i.test(document.body.innerText)), ruta).toBe(false)
    }
  })

  // Numero oficial confirmado por el estudio el 2026-12-03 (+56 9 7743 2183).
  test('WhatsApp enlaza al numero oficial en pestaña nueva, con hover y cursor', async ({ page }) => {
    await abrir(page, '/')
    const wa = page.getByRole('contentinfo').getByRole('link', { name: /WhatsApp/ })
    await expect(wa).toHaveCount(1)
    await expect(wa).toHaveAttribute('href', 'https://wa.me/56977432183')
    await expect(wa).toHaveAttribute('target', '_blank')
    await expect(wa).toHaveAttribute('rel', /\bnoopener\b/)
    await expect(wa).toHaveCSS('cursor', 'pointer')
    await wa.scrollIntoViewIfNeeded()
    const antes = await wa.evaluate((el) => getComputedStyle(el).color)
    await wa.hover()
    // transition-colors: se espera a que el color termine de cambiar.
    await expect.poll(() => wa.evaluate((el) => getComputedStyle(el).color)).not.toBe(antes)
  })
})

// ------------------------------------------------------- Sin marcadores

test.describe('Sin marcadores de relleno', () => {
  test('ninguna ruta de cliente pinta rayas con datos sin fotos', async ({ page }) => {
    for (const ruta of RUTAS_CLIENTE) {
      await abrir(page, ruta)
      const rayas = page.locator('.placeholder-stripes, .placeholder-stripes-dark, .placeholder-stripes-lavender')
      await expect(rayas.filter({ visible: true }), ruta).toHaveCount(0)
      // Las etiquetas de marcador que habia antes del cambio.
      for (const marcador of ['kit · manos en casa', 'foto · manos', 'Fotografía · Estudio', 'Fotografía · Productos', 'Retrato']) {
        await expect(page.getByText(marcador, { exact: true }).filter({ visible: true }), `${ruta}: ${marcador}`).toHaveCount(0)
      }
    }
  })

  test('la ficha de servicio no tiene miniaturas', async ({ page }) => {
    await abrir(page, '/servicios/1')
    const columna = page.getByRole('main').getByRole('heading', { level: 1, name: 'Corte de Pelo' }).locator('..')
    await expect(columna.locator('.aspect-square')).toHaveCount(0)
    await expect(columna.locator('.aspect-\\[4\\/3\\]')).toHaveCount(1)
  })

  test('profesional sin foto muestra sus iniciales en el listado', async ({ page }) => {
    await abrir(page, '/profesionales')
    const principal = page.getByRole('main')
    await expect(principal.getByText('BE', { exact: true })).toBeVisible()
    await expect(principal.getByText('CR', { exact: true })).toBeVisible()
  })

  test('kit sin foto: banner sin columna de imagen', async ({ page }) => {
    await abrir(page, '/tienda')
    const banner = page.getByRole('main').locator('section').filter({ hasText: 'Servicio + producto' })
    await expect(banner).toBeVisible()
    await expect(banner.locator(':scope > *')).toHaveCount(1)
    await expect(banner.getByText('kit · manos en casa')).toHaveCount(0)
  })

  // design.md §3: «Producto, kit, otros → se omite el área de imagen». Hoy la
  // tarjeta conserva el cuadro y pinta el nombre en mono como rotulo.
  test('producto sin foto no pinta rotulo de marcador en su tarjeta', async ({ page }) => {
    await abrir(page, '/tienda')
    const rotulos = page.getByRole('main').locator('[role="img"] span.font-mono')
    await expect(rotulos.filter({ visible: true })).toHaveCount(0)
  })
})

// --------------------------------------------------- Controles reconocibles

test.describe('Controles reconocibles', () => {
  test('todo button habilitado y todo a[href] tienen cursor de mano', async ({ page }) => {
    for (const ruta of RUTAS_CLIENTE) {
      await abrir(page, ruta)
      const sinMano = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')]
          .filter((el) => el.getClientRects().length > 0)
          .filter((el) => getComputedStyle(el).cursor !== 'pointer')
          .map((el) => `${el.tagName} «${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40)}»`),
      )
      expect(sinMano, ruta).toEqual([])
    }
  })

  test('un boton deshabilitado no muestra cursor de mano', async ({ page }) => {
    await abrir(page, '/login')
    // Fuerza uno: basta con que exista algun disabled en el DOM para medirlo.
    const cursor = await page.evaluate(() => {
      const b = document.createElement('button')
      b.disabled = true
      b.textContent = 'x'
      document.body.appendChild(b)
      return getComputedStyle(b).cursor
    })
    expect(cursor).not.toBe('pointer')
  })

  test('ficha de profesional: etiquetas «Ver agenda» y «Reservar»', async ({ page }) => {
    await abrir(page, '/profesionales/1')
    const principal = page.getByRole('main')
    await expect(principal.getByRole('button', { name: 'Ver agenda', exact: true })).toHaveCount(1)
    await expect(principal.getByRole('button', { name: 'Reservar', exact: true })).toHaveCount(2)
    await expect(principal.getByText('Ver agenda completa')).toHaveCount(0)
    await expect(principal.getByText('Reservar →')).toHaveCount(0)
  })
})

test.describe('Controles en movil tactil', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('«Ver agenda» y «Reservar» tienen borde o fondo y miden al menos 44 px', async ({ page }) => {
    await abrir(page, '/profesionales/1')
    const principal = page.getByRole('main')
    const controles = principal.getByRole('button', { name: /^(Ver agenda|Reservar)/ })
    await expect(controles).toHaveCount(3)
    const fondoPagina = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    for (const c of await controles.all()) {
      const caja = (await c.boundingBox())!
      expect(caja.height).toBeGreaterThanOrEqual(44)
      const { borde, fondo } = await c.evaluate((el) => {
        const s = getComputedStyle(el)
        return { borde: parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none', fondo: s.backgroundColor }
      })
      expect(borde || (fondo !== fondoPagina && fondo !== 'rgba(0, 0, 0, 0)')).toBe(true)
    }
  })
})

// ------------------------------------------------------------ Hojas de olivo

const HOJA = 'img[src^="/olivo-"]'
const RUTAS_CON_HOJA = ['/', '/servicios']

test.describe('Hojas de olivo', () => {
  for (const ancho of [360, 390, 1440]) {
    test(`sin desborde horizontal ni interferencia a ${ancho}px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 })
      for (const ruta of RUTAS_CON_HOJA) {
        await abrir(page, ruta)
        // Reveal anima al entrar: recorre la pagina para que todo se monte.
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 400) {
            window.scrollTo(0, y)
            await new Promise((r) => setTimeout(r, 30))
          }
        })
        expect(await page.evaluate(() => document.documentElement.scrollWidth), ruta).toBeLessThanOrEqual(ancho)

        const resumen = await page.evaluate((sel) => {
          const hojas = [...document.querySelectorAll<HTMLImageElement>(sel)]
          const visibles = hojas.filter((h) => h.getClientRects().length > 0 && getComputedStyle(h).display !== 'none')
          const porSeccion = new Map<Element, number>()
          for (const h of visibles) {
            const s = h.closest('section') ?? h.parentElement!
            porSeccion.set(s, (porSeccion.get(s) ?? 0) + 1)
          }
          return {
            todasOcultasAT: hojas.every((h) => h.getAttribute('aria-hidden') === 'true' && h.alt === ''),
            todasSinPuntero: hojas.every((h) => getComputedStyle(h).pointerEvents === 'none'),
            maxPorSeccion: Math.max(0, ...porSeccion.values()),
          }
        }, HOJA)
        expect(resumen.todasOcultasAT, ruta).toBe(true)
        expect(resumen.todasSinPuntero, ruta).toBe(true)
        // La clienta pidio (2026-12-03) mas hojas al entrar al inicio: 2 en movil, 3 en escritorio.
        expect(resumen.maxPorSeccion, ruta).toBeLessThanOrEqual(ancho < 640 ? 2 : 3)

        // El centro de cada control cercano a una hoja es el propio control.
        const tapados = await page.evaluate((sel) => {
          const hojas = [...document.querySelectorAll<HTMLElement>(sel)].filter((h) => h.getClientRects().length > 0)
          const malos: string[] = []
          for (const h of hojas) {
            const r = h.getBoundingClientRect()
            for (const c of document.querySelectorAll<HTMLElement>('a[href], button')) {
              const k = c.getBoundingClientRect()
              if (k.width === 0 || k.right < r.left || k.left > r.right || k.bottom < r.top || k.top > r.bottom) continue
              c.scrollIntoView({ block: 'center' })
              const k2 = c.getBoundingClientRect()
              const el = document.elementFromPoint(k2.left + k2.width / 2, k2.top + k2.height / 2)
              if (el && el.matches(sel)) malos.push(c.innerText.trim().slice(0, 30))
            }
          }
          return malos
        }, HOJA)
        expect(tapados, ruta).toEqual([])
      }
    })
  }
})
