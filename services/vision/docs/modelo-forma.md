# Ficha del modelo de forma de uñas (CNN)

Fecha: 2026-12-04. Código: `entrenamiento/busqueda_forma.py` (búsqueda) y
`entrenamiento/final_forma.py` (modelo final). Tarea 2.3 de `recomendaciones-diseno-unas`.

> Observación estética orientativa. No es un diagnóstico médico.

## Modelo
MobileNetV3Small congelada (ImageNet) + cabeza de 1 capa oculta (256), dropout 0.2,
Adam lr 1e-3, pesos de clase balanceados, parada por val_loss (paciencia 5).
Solo TensorFlow/Keras. 4 clases: almendra, cuadrada, ovalada, redonda.
Partición `54e7bb792af1` (semilla 20261027, 70/15/15, agrupada por casi-duplicados).
Test se leyó **una sola vez**, al final. `confianza_minima_forma = 0.6` (en `metadatos.json`).

## Limpieza y normalización (búsqueda en val, F1 macro, 3 semillas)
- Normalización: pad a cuadrado (0.291) ≈ recorte central 85 % (0.286): se deja el pad.
- Quitar `otra_forma` (60 fotos, la más ruidosa): 0.323 contra 0.269 → **se excluye**.
  `stiletto` (13 fotos) ya estaba fuera por `umbral_clase_rara = 30`.
- Pesos balanceados: 0.311 contra 0.268 sin pesos. Dropout y lr casi irrelevantes.
- Mejor configuración: F1 macro val 0.379 ± 0.032. EfficientNetB0 **no se evaluó** (tiempo).
- Los resultados completos solo existen en el log local de la búsqueda; no están en el repo.

## Resultados en val (n = 347)
Exactitud 0.522, F1 macro 0.392.

| Umbral | Cobertura | Aceptadas | Precisión aceptadas |
|---|---|---|---|
| 0.50 | 0.441 | 153 | 0.654 |
| 0.60 | 0.259 | 90 | 0.678 |
| 0.70 | 0.150 | 52 | 0.769 |
| calibrado (0.892) | 0.003 | 1 | 1.000 |

**⚠ La precisión a 0.60 en val es 0.678 < 0.80.** El modelo no alcanza la precisión objetivo
con una cobertura útil; el umbral calibrado solo acepta 1 foto, así que no sirve.

## Resultados en test (n = 347, una lectura)
Exactitud 0.553, F1 macro 0.369. Por clase (precisión / recall): almendra 0.72 / 0.83,
ovalada 0.33 / 0.21, redonda 0.31 / 0.61, **cuadrada 0.14 / 0.03** (prácticamente no se detecta).
`clases_no_fiables`: `otra_forma` (excluida), `stiletto` (pocas fotos).

## Límites
- Las métricas **no condicionan la instalación** (U.6: se instala siempre) y **no miden fotos de clientas**.
- Etiquetas del lote B hechas por agentes y sin medir; clases parecidas y desbalance: el techo parece venir de los datos.
- Modelo exportado fuera del repo; lo sube el dueño en `modelos.tar.gz` (U.6).
