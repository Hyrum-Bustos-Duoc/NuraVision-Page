import { expect, test, type Page } from '@playwright/test'
import { simularSesionStaff } from './fixtures/sesion'

/**
 * Activar / desactivar un servicio desde el panel.
 *
 * `servicios` se sirve desde memoria con page.route, y la "base" puede cambiar
 * entre la carga del panel y el clic, como pasaria con otra pestaña u otra
 * persona del estudio editando a la vez. El resto de PostgREST responde vacio.
 */

type Fila = Record<string, unknown> & { id: number }

function fila(cambios: Partial<Fila> & { id: number }): Fila {
  return {
    nombre: 'Manicura Completa',
    categoria: 'unas',
    descripcion: 'Limpieza, limado y cuidado de cutículas.',
    duracion_minutos: 60,
    precio_base: 18000,
    activo: true,
    imagen_url: null,
    descripcion_larga: null,
    incluye: [],
    variantes: null,
    abono: 5000,
    duracion_bloques: 1,
    ...cambios,
  }
}

async function abrirPanel(page: Page, filas: Fila[]) {
  const patches: Record<string, unknown>[] = []
  await simularSesionStaff(page)
  await page.route('**/rest/v1/**', (route) => route.fulfill({ json: [] }))
  await page.route('**/rest/v1/servicios*', (route) => {
    const req = route.request()
    if (req.method() === 'PATCH') {
      const cuerpo = req.postDataJSON() as Record<string, unknown>
      patches.push(cuerpo)
      const id = Number(new URL(req.url()).searchParams.get('id')?.replace('eq.', ''))
      const i = filas.findIndex((f) => f.id === id)
      filas[i] = { ...filas[i], ...cuerpo }
      return route.fulfill({ json: [filas[i]] })
    }
    return route.fulfill({ json: filas })
  })
  await page.goto('/admin/servicios')
  await expect(page.getByRole('heading', { name: 'Servicios' })).toBeVisible()
  return { patches }
}

// BUG CONOCIDO (nv-qa 2026-12-04): alternarActivo manda el borrador completo (lost update). Quitar test.fail al arreglarlo.
test.fail('desactivar no pisa un precio cambiado despues de abrir el panel', async ({ page }) => {
  const filas = [fila({ id: 6 })]
  const { patches } = await abrirPanel(page, filas)
  await expect(page.getByRole('button', { name: 'Desactivar Manicura Completa', exact: true })).toBeVisible()

  // Otra sesion del estudio sube el precio mientras este panel sigue abierto.
  filas[0] = { ...filas[0], precio_base: 20000 }

  await page.getByRole('button', { name: 'Desactivar Manicura Completa', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Activar Manicura Completa', exact: true })).toBeVisible()

  expect(patches).toHaveLength(1)
  expect(filas[0].activo).toBe(false)
  // El cambio de estado solo deberia tocar `activo`.
  expect(filas[0].precio_base).toBe(20000)
})

// BUG CONOCIDO (nv-qa 2026-12-04): actualizarServicio aplica las reglas del formulario al desactivar. Quitar test.fail al arreglarlo.
test.fail('una fila antigua que no cumple las reglas del formulario igual se puede desactivar', async ({
  page,
}) => {
  // 45 min: la regla de tramos de 30 llego con el panel; la fila es anterior
  // o se cargo desde el dashboard de Supabase.
  const filas = [fila({ id: 9, nombre: 'Esmaltado Express', duracion_minutos: 45, abono: 3000 })]
  const { patches } = await abrirPanel(page, filas)

  await page.getByRole('button', { name: 'Desactivar Esmaltado Express', exact: true }).click()

  await expect(page.getByRole('button', { name: 'Activar Esmaltado Express', exact: true })).toBeVisible()
  expect(patches).toHaveLength(1)
})

// Guarda: los dos test.fail de arriba dependen de los botones "Desactivar ..." y "Activar ...".
// Si se renombra cualquiera de los dos, esto se pone en rojo en vez de que los test.fail sigan
// "esperadamente" en verde por el timeout del locator.
test('guarda: el panel ofrece Desactivar y Activar con los nombres usados por los tests de bugs', async ({ page }) => {
  await abrirPanel(page, [
    fila({ id: 6 }),
    fila({ id: 9, nombre: 'Esmaltado Express', duracion_minutos: 45, abono: 3000 }),
    fila({ id: 11, nombre: 'Servicio Pausado', activo: false }),
  ])
  await expect(page.getByRole('button', { name: 'Desactivar Manicura Completa', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Desactivar Esmaltado Express', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Activar Servicio Pausado', exact: true })).toBeVisible()
})
