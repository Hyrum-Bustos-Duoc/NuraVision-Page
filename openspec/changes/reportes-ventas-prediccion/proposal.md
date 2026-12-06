# Proposal

## Why

La administradora no puede responder hoy, desde el panel, tres preguntas que
el cliente planteó el 2026-12-05: **cuánto vende el estudio cada mes y en qué,
qué meses suelen ser buenos o malos, y cuánto se espera vender en los
próximos meses** (incluido qué productos se van a agotar). La Analítica
(`indicadores-panel-admin`, 0022) cuenta reservas e ingresos estimados de un
rango, pero no suma la tienda, no compara años y no proyecta nada.

Hay un obstáculo previo: **no existe historia que analizar**. La tienda vende
desde 0013 y las reservas reales se cuentan desde hace pocos meses. Ningún
modelo detecta estacionalidad anual con menos de 12 meses, y ninguno es fiable
con menos de 24. Por eso el cliente aceptó usar datos ficticios.

Dos correcciones a la premisa recibida:

1. **«Citas completadas» casi no existen en la base.** Ninguna pantalla marca
   una reserva como `completada`: el panel solo confirma o cancela
   (`esConfirmable`, `reserva-gestion.types.ts`). Contar solo completadas daría
   ventas de servicios cercanas a 0. Este cambio usa la regla que ya decidió
   0022 (decisión 3): reservas **no canceladas**, con su precio acordado. Ver
   pregunta abierta Q2.
2. **Lo pedido es estadística clásica explicable, no aprendizaje automático.**
   Es lo correcto con 36 puntos mensuales, pero la UI no debe venderlo como
   «IA que aprende»: se rotula «Pronóstico» y explica de dónde sale.

**Cómo sabremos que está resuelto:** el personal abre «Reportes» en el panel y
ve las ventas mensuales de los últimos 36 meses (reales y ficticias
distinguidas), los mejores y peores meses del año, un pronóstico de 6 meses
con rango, los productos que se agotarán antes de fin de mes y un aviso
explícito mientras la fiabilidad sea baja. Una persona sin `es_staff` no
obtiene ningún dato.

## What Changes

- **Historia ficticia en la base real.** Ventas diarias del 2023-12-01 al
  2026-11-30 (36 meses cerrados) sobre los servicios y productos reales del
  catálogo, con estacionalidad (diciembre, mayo por el Día de la Madre,
  febrero y julio bajos), crecimiento anual, fines de semana más fuertes y
  ruido. Marcada como sintética, reproducible y retirable con una sola
  sentencia que no toca ninguna fila real.
- **Una función de base de solo lectura** que devuelve ventas mensuales por
  ítem, separando reales de sintéticas. Solo para el personal (`es_staff()`).
- **Un endpoint en `services/api`** que lee esa función con la sesión del
  personal y calcula: serie mensual, mejores/peores meses, pronóstico de 6
  meses con rango del 80 %, ventas de los últimos 12 meses por servicio y
  producto, productos a reponer y nivel de fiabilidad.
- **Sección «Reportes» en el panel admin** con gráfico histórico + pronóstico,
  mejores meses, ranking por ítem, productos a reponer y botón «Actualizar».

## Decisiones

Tomadas por el usuario el 2026-12-05:

1. **Reportes dentro del panel admin actual**, sección nueva «Reportes».
2. **Actualización por botón «Actualizar»**, sin tarea programada.
3. **Datos sintéticos en la base real (Supabase)**, distinguibles y
   retirables. Cómo se marcan es la pregunta abierta Q1.

Tomadas en esta propuesta (detalle en `design.md`):

4. **Cálculo al pedirlo, sin modelo guardado.** El modelo tarda milisegundos
   sobre menos de 3.000 filas mensuales; guardarlo añade una tabla y un estado
   desfasado, y Render pierde la memoria al dormir. El botón vuelve a pedir el
   reporte y muestra la hora de cálculo.
5. **Los sintéticos pesan 0,3 frente a 1,0 de los reales** en los meses donde
   hay ambos; fuera de ese solapamiento cada mes usa la fuente que tenga.
6. **El endpoint no usa la service role.** Reenvía el JWT del personal a la
   función, y la base decide con `es_staff()` (mismo patrón que 0022).

## Alternativas descartadas

- **Reentrenamiento diario con cron** (descartada por el usuario el
  2026-12-05): exige un worker o un cron externo en Render y un lugar donde
  guardar el resultado, por un cálculo que se hace en milisegundos al pedirlo.
- **Calcular el pronóstico en el navegador** sobre la función SQL: evitaría
  la latencia del arranque en frío de Render (decenas de segundos en el plan
  gratuito), el reenvío del JWT y el despliegue por la rama protegida. Se
  mantiene FastAPI porque el usuario lo eligió y porque deja el cálculo en
  Python, donde vivirán los modelos siguientes. El coste queda en riesgos.
- **Modelos de ML (Prophet, ARIMA automático, redes)**: con 36 puntos no
  superan a una descomposición tendencia × estacionalidad, no se explican a
  la administradora y añaden dependencias pesadas a la imagen de Render.
- **Agregar en Python leyendo las tablas**: PostgREST corta en 1.000 filas
  sin error (misma razón que la decisión 1 de 0022) y obligaría a bajar
  datos de contacto de toda la clientela.
- **Generar los datos ficticios en memoria en la API, sin tocar la base**:
  contradice la decisión 3 del usuario y haría que cada despliegue mostrara
  una historia distinta.

## Fuera de alcance

- Retirar los datos sintéticos: se hará cuando haya 24 meses reales, con la
  sentencia documentada. Nadie lo automatiza.
- Ventas por día de la semana u hora: el generador las incluye para que la
  historia sea realista, pero nadie las pidió como reporte.
- Exportar a PDF/Excel, alertas por correo, pronóstico por profesional.
- Ingresos cobrados (tabla `pagos`): mismo motivo que en 0022.
- Limpiar pedidos o reservas de prueba existentes en producción (ver riesgos).
- Marcar reservas como `completada` desde el panel.

## Impacto

`supabase/migrations/` (esquema + semilla + función), `services/api/app/`
(endpoint y modelo), `frontend/src/` (sección y tipos), configuración de
Render (variable de entorno). El despliegue de la API pasa por
`feature/deploy-api-render`, que exige consentimiento explícito del usuario.
