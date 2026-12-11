# Tasks

Orden por dependencia real: esquema → auditoría RLS → API → contrato → UI →
QA. Cada tarea tiene un solo dueño y toca una sola ruta. Los criterios están
en `specs/reportes-ventas/spec.md` y el contrato en `design.md` sección 1.
La verificación de cada tarea la ejecuta nv-qa (5.1), no el implementador.

## Preguntas abiertas (2026-12-05)

- **Q1. Dónde viven los sintéticos** (`design.md` sección 4). A: columna
  `sintetico` en `reservas`/`pedidos`; B: tabla propia en la misma base.
  **Recomendación: B.** A obliga a filtrar en cada lector existente y un
  olvido muestra 3 años de reservas falsas como reales. Bloquea 1.1. Si se
  elige A, se añade una tarea de filtrado por cada lector listado en
  `design.md` sección 4, y 1.1 pasa a exigir que ninguno muestre sintéticos.
- **Q2. Qué reserva cuenta como venta de servicio.** a) no cancelada (regla
  de 0022); b) solo `completada`. **Recomendación: a)**: ninguna pantalla
  marca `completada`, así que b) da ~0 ventas reales de servicios. Bloquea 1.2.
- **Q3. Volumen de la historia sintética.** Supuesto actual: noviembre de
  2026 ≈ 250 atenciones y 120 unidades de producto (±30 %). **Recomendación:**
  usarlo salvo que el cliente dé cifras reales aproximadas; si las da, se
  calibra a ellas. Bloquea 1.1 solo en ese número.

## 1. Base de datos

- [x] 1.1 **(nv-supabase)** `pending_decision` (Q1, Q3). Historia
  sintética según `design.md` sección 3: almacenamiento elegido en Q1, RLS en
  el mismo archivo (solo personal lee; nadie escribe desde el navegador),
  generación determinista, sentencia de retiro y rollback documentados.
  Criterios: todos los escenarios de «Historia sintética marcada,
  reproducible y retirable», ejecutados en una base local con la salida
  pegada. Depende de: Q1, Q3.

- [x] 1.2 **(nv-supabase)** Función `ventas_mensuales` exactamente según
  `design.md` 1.1 (mismo patrón de seguridad que 0022, reutilizando su
  expresión de precio acordado). Criterios: todos los escenarios de «Ventas
  mensuales solo para el personal». Depende de: 1.1, Q2.

- [x] 1.3 **(nv-rls-auditor)** Auditar 1.1 y 1.2: `es_staff()` antes de
  cualquier lectura; anon, clienta y profesional reciben error y no filas
  filtradas por su RLS; `security invoker`; `search_path = ''`; `execute`
  revocado a `public` y `anon`; la tabla o columnas sintéticas no son
  escribibles por `anon` ni `authenticated`; ninguna política o privilegio
  existente cambia. Criterio: reporte sin hallazgos bloqueantes, o hallazgos
  devueltos a nv-supabase. Depende de: 1.2.

## 2. API

- [x] 2.1 **(nv-fastapi)** `GET /reportes/ventas` según `design.md` 1.2 y
  sección 2: reenvía el JWT recibido a `ventas_mensuales` (sin service role),
  lee stock de `productos`, calcula mezcla, modelo y reposición, y responde el
  shape exacto. Tests con Supabase simulado. Criterios: escenarios de
  «Endpoint de reportes solo para el personal», «Serie histórica y mezcla
  real-sintético», «Pronóstico con rango y mejores meses», «Aviso de
  fiabilidad» y «Productos a reponer»; la fecha de corte se prueba fijando el
  reloj en 2026-12-05 hora de Chile. Sin dependencias nuevas sin declararlas.
  Depende de: 1.3 (los tests unitarios pueden empezar con el contrato).

- [ ] 2.2 **(nv-devops)** Configuración de Render para 2.1: la variable de
  entorno con la clave pública del proyecto si 2.1 la necesita, y el origen
  del panel en producción en `VISION_ORIGENES` si falta. No toca
  `services/api/Dockerfile` ni `arranque.sh`. Criterio: con la API desplegada,
  una petición desde el origen del panel con token de personal recibe 200, y
  sin token, 401. El despliegue pasa por `feature/deploy-api-render` **solo
  con consentimiento explícito del usuario**. Depende de: 2.1.
  **Archivado con esta tarea abierta (2026-12-11):** el despliegue en Render
  sigue pendiente y se rastrea en la tarea 7.1 de
  `reportes-ventas-modelos-comparados`.

## 3. Contrato

- [x] 3.1 **(nv-contracts)** Revisar que la salida real de 1.2, el modelo
  Pydantic de 2.1 y el tipo TypeScript de 4.1 coinciden campo a campo con
  `design.md` 1.1 y 1.2 (nombres, nulabilidad, enteros vs decimales, valores
  de `motivos`). `supabase.ts` no cambia: el front no llama a
  `ventas_mensuales`. Criterio: lista de discrepancias vacía, o devuelta al
  dueño de cada capa. Depende de: 2.1.

## 4. Frontend

- [x] 4.1 **(nv-frontend)** Sección «Reportes» en la navegación del panel,
  junto a «Analítica», que consume `GET /reportes/ventas` con el token de la
  sesión y la URL base que ya usa el cliente de la API de visión. Reutiliza
  `Card`, `EmptyState`, `Button`, `formatPrice`, `MONTHS_SHORT` y el estilo de
  gráficos de la Analítica. Criterios: todos los escenarios de «Sección
  "Reportes" en el panel» y el aviso de «Aviso de fiabilidad»; `tsc -p
  tsconfig.app.json`, build y lint en pass. Depende de: 3.1 (puede maquetar
  con un objeto de ejemplo del contrato desde el inicio).

## 5. QA

- [x] 5.1 **(nv-qa)** Verificar todos los escenarios de la spec contra base
  local con la historia generada, API local y panel, atacando permisos
  (anon, clienta, profesional, token vencido), datos sucios (producto
  borrado, precio de variante no numérico), límites (meses sin ventas, 4/10/24
  meses de serie), tiempo (pedido a las 23:30 de Chile del último día del
  mes) y red (API dormida, 503). Criterio: reporte con pasos de reproducción
  de cada fallo, o todos en pass con evidencia. Depende de: 4.1, 2.2.
