# Proposal

## Why

Tres correcciones a la premisa, antes del problema:

1. **Con la historia sintética de 0027, el modelo estadístico parte con
   ventaja estructural.** El generador es tendencia × estacionalidad mensual ×
   día de semana con ruido acotado (0027, «Semilla determinista»): es casi
   exactamente la forma que ajusta la línea base. Lo más probable es que una
   red neuronal empate o pierda, y si gana será por detalles del generador
   (tendencia exponencial frente a la recta). **Ganar aquí demuestra que el
   pipeline de comparación funciona, no que el modelo prediga ventas reales.**
   La spec lo convierte en un aviso visible, no en una nota al pie.
2. **La regla para declarar ganador se fija antes de ver resultados** (esta
   propuesta, 2026-12-06). Ajustar hiperparámetros o la regla mirando el
   backtest hasta que gane la red es fuga de selección, y es lo primero que
   preguntaría un profesor.
3. **La API no entrena.** Hoy la API corre en Render plan Free (512 MB de RAM,
   comentario del `Dockerfile` de `feature/deploy-api-render`) y ya carga
   MediaPipe, OpenCV y LiteRT. Añadir `torch` (cientos de MB solo la rueda
   CPU) arriesga el despliegue vivo. Ver Q1.

El problema: el proyecto se presenta como trabajo de IA y aprendizaje profundo,
pero «Reportes» (cambio `reportes-ventas-prediccion`) solo tiene un modelo
estadístico, sin ninguna medida de qué tan bien predice. El personal y el
equipo no pueden mostrar hoy **cuánto se equivoca cada modelo, medido de la
misma forma, y cuál se equivoca menos**.

**Cómo sabremos que está resuelto:** en «Reportes» aparece una tabla con 4
modelos (2 líneas base, 2 neuronales), su error MAE y MAPE en el mismo
backtest, el ganador marcado, sus pronósticos superpuestos en el gráfico y el
aviso de demostración técnica. Si el resultado neuronal falta, está obsoleto o
es inválido, la sección muestra la línea base y el motivo; el endpoint nunca
responde 5xx por ello.

## Dependencia

Este cambio **depende de `reportes-ventas-prediccion`** (rama
`feature/reportes-ventas`, PR #75 a `develop`, sin mergear al 2026-12-06).
Ese cambio tiene pendientes: actualizar su `design.md` 1.1 con el
`greatest(0, …)` que ya aplica 0027, marcar `tasks.md` y archivarlo. **Ninguna
tarea de implementación empieza antes de que esté mergeado y archivado.** Las
tareas que dependen además de la arquitectura nueva están marcadas (Q3).

## What Changes

- **Entrenamiento y backtest offline**, con un script reproducible fuera de la
  imagen de la API: 4 modelos (naive estacional, estadístico actual, LSTM, TCN)
  evaluados con origen rodante sobre la misma serie mensual.
- **Una función SQL de ventas diarias** (solo personal) que alimenta el
  entrenamiento, y **una tabla de resultados** (solo lectura para el personal)
  donde el script guarda métricas y pronósticos.
- **`GET /reportes/ventas` añade `comparacion`**: lee el último resultado, lo
  valida y degrada a la línea base si no sirve. Los campos actuales no cambian.
- **Sección de comparación en «Reportes»**: tabla, insignia del ganador,
  pronósticos superpuestos, aviso y explicación en lenguaje llano.

## Decisiones

Tomadas por el usuario (antes del 2026-12-06):

1. Modelos neuronales sí, comparando varios contra el estadístico.
2. Entrenar con datos diarios o semanales (~1.100 días sintéticos), no con 36
   puntos mensuales.
3. Mantener el aviso de que con datos sintéticos es una demostración técnica.

Propuestas aquí, pendientes de confirmación (detalle en `design.md` §7):
Q1 offline, Q2 diarios, Q4 LSTM + TCN, Q5 entrenamiento a cargo de nv-fastapi
fuera de la imagen. Q3 (arquitectura nueva) es desconocida.

## Descartado y por qué (2026-12-06)

- **`torch` en la API de Render**: 512 MB de RAM, imagen pesada, arranque en
  frío más lento, y cualquier cambio de imagen pasa por la rama protegida.
- **Exportar a ONNX o reimplementar la inferencia en numpy dentro de la API**:
  la API no necesita inferir; con el pronóstico ya guardado no hay nada que
  ejecutar. Añadiría un motor (o una reimplementación que puede divergir del
  modelo entrenado) sin consumidor.
- **Reentrenar al pulsar «Actualizar»**: minutos de CPU por petición en un plan
  gratuito, resultados que cambian entre clics, y exige `torch` en la API.
- **Servicio separado de entrenamiento (worker, otro contenedor)**: un segundo
  despliegue y un coste fijo para una tarea que se ejecuta a mano, rara vez.
- **Edge Function de Supabase**: Deno/TypeScript, sin `torch`; límites de
  tiempo y memoria inferiores a un entrenamiento.
- **Guardar los resultados como archivo en la imagen o en git**: cada
  reentrenamiento obligaría a redeplegar la API por la rama protegida.
- **Guardar los pesos en la base**: nadie los lee; la API sirve el pronóstico
  ya calculado. Se conservan solo donde el script los deje (fuera de alcance).
- **Entrenar con los 36 puntos mensuales**: 24–30 puntos por origen de
  backtest; cualquier red con más parámetros que puntos memoriza.
- **Datos semanales**: las semanas no encajan en meses (hay que repartir
  semanas partidas al agregar) y se pierde el patrón por día de semana, que
  es la señal más fuerte de la historia diaria.
- **GRU, Transformer/TFT, N-BEATS, Prophet, ARIMA**: ver Q4 en `design.md`.
- **Umbral de obsolescencia en días**: ver `design.md` §5.

## Fuera de alcance

- Pronóstico neuronal por ítem y uso neuronal en `a_reponer` o `por_item`:
  siguen con el estadístico. Nadie lo pidió y multiplica los entrenamientos.
- Búsqueda de hiperparámetros: con 7 orígenes, buscar sobre el mismo backtest
  sobreajusta la selección (Why, punto 2). Hiperparámetros fijos.
- Varias semillas con métricas promediadas: una semilla fija basta para la
  demostración; el riesgo queda en `design.md` §8.
- Reentrenamiento programado o desde el panel.
- Cambiar el modelo estadístico, la mezcla real/sintético o la fiabilidad.

## Impacto

`supabase/migrations/` (función + tabla), entrenamiento offline en una ruta
fuera de `services/api/app/` (dueño: Q5 de `design.md` §7), `services/api/app/`
(lectura y degradación), `frontend/src/` (sección y tipos). El despliegue de la
API pasa por `feature/deploy-api-render`, que exige consentimiento explícito
del usuario; este cambio no toca su `Dockerfile` ni `arranque.sh` ni añade
dependencias a `services/api/requirements.txt`.
