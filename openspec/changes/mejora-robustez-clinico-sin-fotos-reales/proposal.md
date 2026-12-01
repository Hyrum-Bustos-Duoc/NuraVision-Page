# Proposal

## Why

El clasificador `estado_clinico` se entrenó con recortes web de una sola uña
(`kaggle_nail`) y en producción recibe recortes de 224 px de fotos de celular.
La FICHA de `kaggle_nail` (§12, 2026-11-17) ya midió lo que pasa con fotos
peores que las de entrenamiento: con el umbral del modelo instalado, la
precisión de lo que afirma baja en 9 de 11 degradaciones sintéticas (hasta
0,56 con la foto muy oscura). Además acepta 18 `sin_senales` sobre fotos que
sí tienen señal, 7 de ellas graves.

Una de las diferencias más comunes entre una foto de celular y una foto web no
está cubierta: la **dominante de color** (balance de blancos de interior,
cálido o frío). No hay ninguna normalización de color, ni en el entrenamiento
ni en el servicio. Tampoco existe una degradación que la simule. Para varias
señales el color es justamente la evidencia (banda oscura, uña de Terry,
manchas blancas).

No hay fotos reales de celular con etiqueta: el arnés (tarea U.6 de
`reporte-clinico-unas`) sigue sin fotos. Por eso todo lo que este cambio puede
demostrar se mide sobre **degradaciones sintéticas de fotos de train+val**,
con predicciones fuera de pliegue (OOF). No demuestra nada sobre fotos reales.
Lo decimos ahora para que nadie lea las métricas de este cambio como prueba
de que funciona en celular.

Sabremos que el problema quedó resuelto, en lo que se puede medir sin fotos
reales, cuando se cumplan los criterios A1–A6 de `design.md` en una corrida
de `robustez` sobre la misma partición (huella `b91057db6870`). El modelo
elegido debe afirmar más (más cobertura) en la mezcla de fotos limpias y
degradadas, con la dominante de color incluida, sin perder precisión en
ninguna degradación, sin perder F1 en las fotos limpias más allá del ruido y
sin borrar la señal de color de las clases que dependen de ella.

### Premisas del encargo que hay que corregir

1. **El entrenamiento ya simula el celular.** Desde el 2026-11-17,
   `busqueda_clinica robustez` compara tres aumentos (`ninguno`, `geometrico`,
   `degradacion`). El aumento `degradacion` entrena con
   `degradaciones.aleatoria`, que sortea ruido, desenfoque, brillo, JPEG, baja
   resolución y rotación (FICHA §12). Lo que falta es **una sola familia: la
   dominante de color**. El modelo instalado (`0.1.0`) es el de `ninguno`; el
   candidato con `degradacion` se midió, pero no se instaló. Por eso el cambio
   2 se reduce a añadir esa familia y repetir la comparación. No hay que
   construir el aumento.
2. **0,678 es el F1 de test, no el de OOF.** Se midió sobre 71 fotos, y test ya
   se leyó dos veces (FICHA §11 y §12). La referencia en OOF es 0,665 (modelo
   instalado), y el aumento `degradacion` ya dio 0,643 de media en OOF limpia.
   Un criterio «F1 OOF ≥ 0,678» compara dos cosas distintas y rechazaría de
   antemano el aumento que ya se sabe más robusto. El error estándar del F1
   macro con 279 fotos es de ~0,03, así que diferencias menores son ruido.
   Ver A2 en `design.md`.
3. **La normalización no puede ir en `cargar_imagen`.** Las degradaciones se
   aplican *después* de `cargar_imagen`. Si la normalización fuera ahí, en el
   entrenamiento se normalizaría la foto antes de ponerle la dominante, y en
   el servicio, después: el experimento mediría un sistema que no existe.
   Además, `cargar_imagen` la usan también `forma` y `estado`. La
   normalización debe ser lo último antes del modelo. Se recomienda meterla
   **dentro del grafo del modelo exportado** (decisión 2 de `design.md`).
4. **Los modelos ya entrenados no quedan invalidados en el servicio.** El
   `0.1.0` se entrenó sin normalizar y se sirve sin normalizar: es correcto.
   Lo que no se puede reutilizar para un brazo normalizado es lo calculado
   con entradas sin normalizar (embeddings cacheados, `robustez.json` del
   2026-11-17, `referencia_primer_plano.json`). Ver el contrato de datos.

## What Changes

- Una normalización de color por foto, **gray-world**, como opción medida y
  no impuesta: se entrena y evalúa con y sin ella, y se instala solo si gana
  según la regla existente (`elegir_aumento`) y los criterios A1–A6.
- Una séptima familia de degradación, la **dominante de color**, en el aumento
  de entrenamiento y en dos niveles fijos de evaluación (`calida`, `fria`).
- `robustez` compara los 3 aumentos por 2 opciones de normalización (6 brazos)
  e informa las cifras que necesitan los criterios A1–A6.
- `metadatos.json` gana `entrada.normalizacion_color`, y `model.version` pasa
  a `0.2.0`.
- Recomendado (Q1 = a): el servicio **no cambia**. La rama desplegada en
  Render sirve el modelo nuevo sin tocar su código.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `entrenamiento-clinico`: normalización de color, familia de dominante,
  comparación de 6 brazos y versionado del modelo exportado.
- `reporte-clinico-unas`: cómo trata el servicio un modelo con o sin
  `normalizacion_color` (sin cambio de código si Q1 = a).

## Impact

- `services/vision/entrenamiento/` (degradaciones, búsqueda y exportación) y
  sus tests: nv-vision.
- `services/api/app/vision/`: sin cambios si Q1 = a. Con Q1 = b, cambia
  `entrada()` y la carga de metadatos, y hay que redesplegar el API antes de
  instalar el modelo.
- **Contrato HTTP (Pydantic/TypeScript): sin cambios.** El frontend no se
  toca.
- Rama `feature/deploy-api-render`, `services/api/Dockerfile` y
  `services/api/arranque.sh`: **no se tocan**. Instalar el modelo nuevo es
  reemplazar `modelos.tar.gz` (decisión del usuario, U.3).
- Datos: no se guarda ninguna foto nueva. Las copias degradadas viven solo en
  memoria durante el entrenamiento.
