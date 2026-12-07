# Tabla conjunta: pronostico de ventas y CNN de salud

Generado por `python -m ventas_ml` desde el artefacto de una corrida (design.md §8 de `openspec/changes/reportes-ventas-modelos-comparados`). No editar a mano.

**Las dos tareas no son comparables.** Ventas es regresion de una serie temporal (error en pesos); el CNN es clasificacion de imagenes (F1, exactitud). Distintos datos, distintas metricas y distinto tipo de salida: este documento no declara a una mejor que la otra.

## Ventas (regresion de series)

- Fuente: `sintetica`. Corte: `2026-11`. Semilla: `20261206`.
- Entrenado en: `2026-12-07T00:57:52-03:00`. Version: `python 3.14.4; torch 2.15.0; optuna 5.1.0; 6fd1355+cambios`.
- Dias de historia diaria: 1826. Backtest: 7 origenes x 6 meses = 42 pares.

**Aviso: datos sinteticos.** La serie se genero con nivel x estacionalidad semanal x estacionalidad anual x ruido, casi la misma forma que ajusta el modelo estadistico. Que un modelo gane aqui demuestra que el metodo de comparacion funciona, no como rinde con ventas reales: el modelo pudo aprender la formula que genero los datos.

| Modelo | MAE (rige) | RMSE | MAPE % | Precision sube | Recall sube | F1 sube |
|---|---|---|---|---|---|---|
| Naive estacional | $95 646 | $180 534 | 2.19 | 0.62 | 0.94 | 0.74 |
| Estadistico (API) | $152 374 | $194 003 | 3.55 | 0.76 | 0.94 | 0.84 |
| LSTM | $107 579 | $135 385 | 2.52 | 0.84 | 0.94 | 0.89 |
| TCN | $113 791 | $141 810 | 2.67 | 0.80 | 0.94 | 0.86 |

**Ganador por MAE** (desempate del 1 % a favor del mas simple): Naive estacional. RMSE, MAPE y F1 son informativos y no deciden.

- LSTM: intento 15 de 20, mae_interno $138 382, parametros `{'capas': 2, 'neuronas': 32, 'dropout': 0.1404128130587426, 'lr': 0.0003558699952071039, 'ventana_dias': 56}`.
- TCN: intento 9 de 20, mae_interno $139 068, parametros `{'kernel': 2, 'dilataciones': [1, 2, 4, 8, 16], 'canales': 16, 'dropout': 0.02117721677370853, 'lr': 0.0008653716700135592}`.

## Salud (clasificacion de imagenes)

Cifras ya documentadas; no se volvieron a medir. Cada una indica su archivo y seccion en `services/vision/docs/`. Las columnas de test de `experimentos-cabeza.md` no se citan: ese documento las declara no oficiales.

> Senal orientativa para consultar con un profesional. No es un diagnostico medico. (`parrilla-cabezal.md`)

> Metricas OOF sobre recortes web de una sola una (Kaggle `arthitaya/nail-dataset`, licencia «Unknown»): no dicen como se comporta el modelo con fotos de celular. (`parrilla-cabezal.md`)

> Observación estética orientativa. No es un diagnóstico médico. (`modelo-forma.md`)

| Modelo | Metrica | Valor | Fuente |
|---|---|---|---|
| estado_clinico 0.1.0 (referencia) | F1 macro OOF, CV 5 pliegues (279 fotos) | 0,66513 | `parrilla-cabezal.md`, «Montaje» |
| estado_clinico 0.1.0 (referencia) | log loss OOF | 1,05775 | `parrilla-cabezal.md`, «Montaje» |
| estado_clinico 0.1.0 (referencia) | F1 macro OOF medio, 3 semillas de confirmacion | 0,6277 | `parrilla-cabezal.md`, «Confirmacion (pareada, semillas nuevas)» |
| forma de unas (MobileNetV3Small) | exactitud en val (n = 347) | 0.522 | `modelo-forma.md`, «Resultados en val (n = 347)» |
| forma de unas (MobileNetV3Small) | F1 macro en val (n = 347) | 0.392 | `modelo-forma.md`, «Resultados en val (n = 347)» |
| forma de unas (MobileNetV3Small) | F1 macro en test (n = 347, una lectura) | 0.369 | `modelo-forma.md`, «Resultados en test (n = 347, una lectura)» |
