import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AVISO_RECOMENDACIONES } from './recomendaciones'

// La pantalla muestra el `aviso` que manda la API y solo cae al del front si llega vacio:
// si los dos textos divergen, la clienta ve uno u otro segun la respuesta. Se lee la
// constante de Python tal cual esta en el repo para que ningun cambio toque solo un lado.
function avisoDeLaApi(): string {
  const py = readFileSync(resolve(__dirname, '../../../../../services/api/app/schemas/recomendaciones.py'), 'utf8')
  const bloque = py.match(/^AVISO_DISENO = \(([\s\S]*?)^\)/m)
  if (!bloque) throw new Error('No se encontró AVISO_DISENO en recomendaciones.py')
  return [...bloque[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join('')
}

describe('aviso de recomendaciones: front y API', () => {
  it('AVISO_RECOMENDACIONES es idéntico a AVISO_DISENO de la API', () => {
    expect(AVISO_RECOMENDACIONES).toBe(avisoDeLaApi())
  })
})
