// Fija el encuadre de las fotos de producto que vienen en 16:9 con el producto
// a la derecha (las del carrusel), para que se vean centradas en las tarjetas
// cuadradas. Solo toca productos con foto y SIN encuadre: no pisa lo que ya
// se ajusto a mano. Idempotente.
//
// Uso (desde frontend/), primero en seco y luego de verdad:
//   read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
//   node --env-file=.env.local scripts/centrar-fotos-productos.mjs
//   node --env-file=.env.local scripts/centrar-fotos-productos.mjs --aplicar
//
// Encuadre {x:100, y:50, zoom:1}: en una foto 16:9 recortada a cuadrado, x=100
// muestra el 56 % derecho, donde esta el producto.
import { createClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL
const clave = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !clave) {
  console.error('Falta VITE_SUPABASE_URL (en frontend/.env.local) o SUPABASE_SERVICE_ROLE_KEY (exportala en la terminal)')
  process.exit(1)
}

const aplicar = process.argv.includes('--aplicar')
const ENCUADRE = { x: 100, y: 50, zoom: 1 }
const supabase = createClient(url, clave, { auth: { persistSession: false } })

const { data, error } = await supabase
  .from('productos')
  .select('slug, imagen_url, imagen_encuadre')
  .not('imagen_url', 'is', null)
  .is('imagen_encuadre', null)
if (error) {
  console.error(error.message)
  process.exit(1)
}

console.log(`${data.length} productos con foto y sin encuadre${aplicar ? '' : ' (en seco: no se escribe nada)'}`)
let fallos = 0
for (const { slug } of data) {
  if (!aplicar) {
    console.log(`  pendiente ${slug}`)
    continue
  }
  const { error: e } = await supabase.from('productos').update({ imagen_encuadre: ENCUADRE }).eq('slug', slug)
  if (e) {
    fallos++
    console.error(`FALLO ${slug}: ${e.message}`)
  } else {
    console.log(`ok ${slug}`)
  }
}
process.exit(fallos ? 1 : 0)
