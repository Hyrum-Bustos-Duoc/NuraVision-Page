# Experimentos de la cabeza de `estado_clinico` (2026-11-30)

> Senal orientativa para consultar con un profesional. No es un diagnostico
> medico. Metricas sobre recortes web de una sola una (Kaggle
> `arthitaya/nail-dataset`, licencia «Unknown»): no dicen como se comporta el
> modelo con fotos de celular.

Datos crudos: `experimentos-cabeza.json` (todas las corridas, por semilla, con
matrices de confusion; sin nombres de archivo). Script:
`entrenamiento/experimentos_cabeza.py`.

> **Exposicion de test (no oficial).** Esta corrida leyo las 71 fotos de test
> y su F1 por variante aparece abajo. No elegia nada (la seleccion era con
> val), pero tenerlo delante al decidir es elegir con test (QA 2026-11-30;
> `openspec/changes/mejora-cabezal-cnn`, proposal, premisa 3). Desde el
> 2026-11-30 el script ya no carga test. Las columnas de test se conservan
> como registro de lo que se leyo, no como criterio: la comparacion valida
> de cabezales es la parrilla OOF de `parrilla-cabezal.md`.

## Montaje

| Que | Valor |
|---|---|
| Dataset | `Nail.zip` (sha256 `294e0f82…0064a0424`, 4.223.639 bytes), preparado con `preparar_clinico.py`: 350 fotos >= 64 px, 223 series (`series.csv` sha256 `5e450084…`, el de la FICHA) |
| Particion | `dividir` con series, huella `b91057db6870` (la de la FICHA, seccion 11): train 224, val 55, test 71 |
| Base | MobileNetV3Small ImageNet, congelada (939.120 parametros); embeddings cacheados |
| Entrenamiento | La fase 1 de `modelo.entrenar`: Adam 1e-3, lote 32, pesos de clase, early stopping sobre `val_loss` con paciencia 5 y restauracion de la mejor epoca. **Sin fine-tuning (fase 2)** |
| Aumento | `[aumento]` de `config.toml`; una vista nueva por epoca (60 vistas precalculadas por semilla) |
| Semillas | 5 (20261027 + 100·k) en **todas** las variantes. Cambian inicializacion, dropout, barajado y sorteo del aumento; la particion no cambia. Pareadas: la semilla k es la misma en todas las variantes |
| Seleccion | Solo val. Etapa 1: un eje a la vez desde el baseline. Etapa 2: combinacion de los mejores valores de cada eje (por F1 macro media en val) y su gemela con o sin capa oculta. Test se lee por variante y no decide nada |
| Veredicto (fijado antes de correr) | «supera» si la media de las diferencias pareadas de F1 macro en val contra el baseline es > 0,02 **y** > 2 errores estandar de esas diferencias |
| Reproducibilidad | Dos ejecuciones completas dieron JSON identicos campo por campo (sin contar los tiempos); ademas el script reentrena la semilla 0 del baseline y falla si no sale identica |

**Baseline** = la config actual de `[entrenamiento]`: Dropout 0,2 + Dense
softmax, sin capa oculta, early stopping con tope de 20 epocas, con aumento.
**No es el modelo instalado** de `estado_clinico` (dropout 0,5, suavizado 0,1,
38 epocas sobre 9 copias por epoca, entrenado en train+val; F1 test 0,678).

## Tabla comparativa (media ± desviacion entre 5 semillas)

| variante | etapa | parametros | epocas efectivas | val acc | val P macro | val R macro | val F1 macro | test acc | test P macro | test R macro | test F1 macro | Δ F1 val (ee) | supera |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | 1 | 944,313 | 19.6 | 0.484 ± 0.033 | 0.498 ± 0.055 | 0.474 ± 0.037 | 0.431 ± 0.032 | 0.468 ± 0.034 | 0.525 ± 0.037 | 0.542 ± 0.035 | 0.483 ± 0.037 | +0.000 (0.000) | no |
| dropout_0.3 | 1 | 944,313 | 19.8 | 0.491 ± 0.029 | 0.495 ± 0.047 | 0.482 ± 0.030 | 0.434 ± 0.029 | 0.445 ± 0.029 | 0.499 ± 0.036 | 0.515 ± 0.009 | 0.455 ± 0.027 | +0.003 (0.005) | no |
| dropout_0.4 | 1 | 944,313 | 19.8 | 0.484 ± 0.035 | 0.492 ± 0.054 | 0.473 ± 0.039 | 0.428 ± 0.034 | 0.425 ± 0.048 | 0.503 ± 0.059 | 0.498 ± 0.036 | 0.437 ± 0.048 | -0.002 (0.005) | no |
| dropout_0.5 | 1 | 944,313 | 19.8 | 0.469 ± 0.041 | 0.483 ± 0.056 | 0.463 ± 0.043 | 0.419 ± 0.039 | 0.423 ± 0.034 | 0.486 ± 0.049 | 0.490 ± 0.025 | 0.434 ± 0.035 | -0.012 (0.005) | no |
| sin_parada_20 | 1 | 944,313 | 20.0 | 0.487 ± 0.035 | 0.500 ± 0.057 | 0.477 ± 0.039 | 0.433 ± 0.033 | 0.462 ± 0.039 | 0.520 ± 0.044 | 0.539 ± 0.037 | 0.478 ± 0.042 | +0.003 (0.003) | no |
| parada_60 | 1 | 944,313 | 31.8 | 0.520 ± 0.010 | 0.530 ± 0.014 | 0.511 ± 0.015 | 0.458 ± 0.014 | 0.501 ± 0.032 | 0.559 ± 0.055 | 0.577 ± 0.033 | 0.514 ± 0.033 | +0.028 (0.010) | si |
| sin_parada_60 | 1 | 944,313 | 60.0 | 0.549 ± 0.027 | 0.553 ± 0.022 | 0.536 ± 0.031 | 0.484 ± 0.028 | 0.527 ± 0.029 | 0.605 ± 0.041 | 0.612 ± 0.043 | 0.553 ± 0.036 | +0.054 (0.015) | si |
| sin_aumento | 1 | 944,313 | 20.0 | 0.527 ± 0.039 | 0.517 ± 0.031 | 0.505 ± 0.034 | 0.474 ± 0.030 | 0.546 ± 0.015 | 0.558 ± 0.038 | 0.535 ± 0.040 | 0.516 ± 0.022 | +0.044 (0.015) | si |
| 1_capa_128_relu | 1 | 1,014,137 | 13.0 | 0.535 ± 0.042 | 0.537 ± 0.038 | 0.524 ± 0.042 | 0.471 ± 0.037 | 0.510 ± 0.047 | 0.568 ± 0.041 | 0.582 ± 0.062 | 0.527 ± 0.057 | +0.040 (0.023) | no |
| 2_capas_128_relu | 1 | 1,030,649 | 13.2 | 0.476 ± 0.041 | 0.501 ± 0.027 | 0.470 ± 0.035 | 0.416 ± 0.034 | 0.501 ± 0.042 | 0.541 ± 0.058 | 0.558 ± 0.061 | 0.505 ± 0.049 | -0.014 (0.016) | no |
| 1_capa_64_relu | 1 | 976,633 | 17.6 | 0.476 ± 0.027 | 0.505 ± 0.035 | 0.469 ± 0.029 | 0.420 ± 0.031 | 0.485 ± 0.037 | 0.563 ± 0.054 | 0.538 ± 0.064 | 0.500 ± 0.058 | -0.011 (0.017) | no |
| 1_capa_256_relu | 1 | 1,089,145 | 13.2 | 0.509 ± 0.046 | 0.530 ± 0.027 | 0.499 ± 0.047 | 0.449 ± 0.038 | 0.527 ± 0.049 | 0.575 ± 0.055 | 0.588 ± 0.050 | 0.534 ± 0.054 | +0.019 (0.017) | no |
| 1_capa_512_relu | 1 | 1,239,161 | 7.8 | 0.484 ± 0.042 | 0.522 ± 0.076 | 0.478 ± 0.059 | 0.433 ± 0.062 | 0.552 ± 0.032 | 0.616 ± 0.057 | 0.619 ± 0.044 | 0.556 ± 0.040 | +0.002 (0.039) | no |
| 1_capa_128_gelu | 1 | 1,014,137 | 14.4 | 0.524 ± 0.033 | 0.540 ± 0.027 | 0.516 ± 0.034 | 0.467 ± 0.033 | 0.510 ± 0.073 | 0.571 ± 0.073 | 0.582 ± 0.075 | 0.532 ± 0.079 | +0.036 (0.026) | no |
| 1_capa_128_swish | 1 | 1,014,137 | 13.6 | 0.524 ± 0.015 | 0.545 ± 0.019 | 0.519 ± 0.018 | 0.468 ± 0.020 | 0.518 ± 0.051 | 0.573 ± 0.058 | 0.589 ± 0.055 | 0.538 ± 0.056 | +0.038 (0.018) | si |
| 1_capa_128_elu | 1 | 1,014,137 | 13.4 | 0.520 ± 0.028 | 0.546 ± 0.019 | 0.517 ± 0.028 | 0.468 ± 0.023 | 0.524 ± 0.061 | 0.590 ± 0.056 | 0.609 ± 0.050 | 0.548 ± 0.062 | +0.037 (0.022) | no |
| 1_capa_128_tanh | 1 | 1,014,137 | 10.4 | 0.513 ± 0.039 | 0.523 ± 0.023 | 0.505 ± 0.036 | 0.450 ± 0.033 | 0.485 ± 0.055 | 0.550 ± 0.041 | 0.564 ± 0.046 | 0.503 ± 0.050 | +0.020 (0.020) | no |
| combo_1_capas | 2 | 1,014,137 | 60.0 | 0.604 ± 0.030 | 0.568 ± 0.027 | 0.559 ± 0.026 | 0.534 ± 0.029 | 0.617 ± 0.044 | 0.662 ± 0.048 | 0.611 ± 0.061 | 0.597 ± 0.049 | +0.103 (0.018) | si |
| combo_0_capas | 2 | 944,313 | 60.0 | 0.585 ± 0.015 | 0.553 ± 0.004 | 0.551 ± 0.015 | 0.513 ± 0.019 | 0.580 ± 0.015 | 0.633 ± 0.012 | 0.571 ± 0.023 | 0.558 ± 0.015 | +0.082 (0.013) | si |

`combo_1_capas` = 1 capa de 128 relu, dropout 0,3, sin aumento, 60 epocas
fijas sin parada. `combo_0_capas` = lo mismo sin capa oculta. En la etapa 2
ganaron por eje: dropout 0,3, `sin_parada_60`, `sin_aumento`, 1 capa, 128
unidades y relu.

Recall por clase de `revision_profesional` (media entre semillas). Soporte en
val / test: linea_beau 7/9, linea_oscura 7/7, acropaquia 4/4, linea_mees 3/3,
onicolisis 9/8, una_terry 6/7, mancha_blanca 5/7.

| variante | linea_beau (val/test) | linea_oscura (val/test) | acropaquia (val/test) | linea_mees (val/test) | onicolisis (val/test) | una_terry (val/test) | mancha_blanca (val/test) |
|---|---|---|---|---|---|---|---|
| baseline | 0.60 / 0.33 | 0.51 / 0.89 | 0.90 / 0.75 | 0.00 / 0.87 | 0.62 / 0.42 | 0.77 / 0.63 | 0.44 / 0.37 |
| dropout_0.3 | 0.63 / 0.31 | 0.49 / 0.83 | 1.00 / 0.70 | 0.00 / 0.80 | 0.67 / 0.42 | 0.73 / 0.63 | 0.40 / 0.34 |
| dropout_0.4 | 0.63 / 0.31 | 0.49 / 0.77 | 0.95 / 0.80 | 0.00 / 0.80 | 0.67 / 0.38 | 0.70 / 0.51 | 0.40 / 0.34 |
| dropout_0.5 | 0.63 / 0.33 | 0.49 / 0.80 | 0.95 / 0.70 | 0.00 / 0.80 | 0.58 / 0.35 | 0.70 / 0.51 | 0.40 / 0.34 |
| sin_parada_20 | 0.60 / 0.31 | 0.51 / 0.89 | 0.90 / 0.75 | 0.00 / 0.87 | 0.64 / 0.42 | 0.77 / 0.63 | 0.44 / 0.37 |
| parada_60 | 0.66 / 0.38 | 0.49 / 0.83 | 1.00 / 0.80 | 0.00 / 0.87 | 0.73 / 0.60 | 0.77 / 0.69 | 0.56 / 0.40 |
| sin_parada_60 | 0.69 / 0.40 | 0.51 / 0.86 | 0.95 / 0.90 | 0.00 / 0.80 | 0.78 / 0.65 | 0.83 / 0.74 | 0.64 / 0.43 |
| sin_aumento | 0.60 / 0.42 | 0.54 / 1.00 | 0.85 / 0.25 | 0.00 / 0.53 | 0.71 / 0.55 | 0.77 / 0.71 | 0.48 / 0.49 |
| 1_capa_128_relu | 0.74 / 0.40 | 0.46 / 0.89 | 1.00 / 0.70 | 0.00 / 0.80 | 0.73 / 0.53 | 0.77 / 0.63 | 0.56 / 0.54 |
| 2_capas_128_relu | 0.49 / 0.22 | 0.34 / 0.71 | 1.00 / 0.70 | 0.00 / 0.80 | 0.73 / 0.53 | 0.83 / 0.77 | 0.48 / 0.49 |
| 1_capa_64_relu | 0.46 / 0.29 | 0.43 / 0.89 | 0.95 / 0.50 | 0.00 / 0.87 | 0.71 / 0.45 | 0.83 / 0.60 | 0.48 / 0.49 |
| 1_capa_256_relu | 0.71 / 0.42 | 0.34 / 0.80 | 0.90 / 0.75 | 0.00 / 0.73 | 0.73 / 0.55 | 0.83 / 0.80 | 0.64 / 0.51 |
| 1_capa_512_relu | 0.60 / 0.31 | 0.34 / 0.91 | 0.80 / 0.75 | 0.13 / 0.87 | 0.71 / 0.62 | 0.80 / 0.74 | 0.52 / 0.57 |
| 1_capa_128_gelu | 0.69 / 0.42 | 0.43 / 0.86 | 1.00 / 0.70 | 0.00 / 0.87 | 0.71 / 0.45 | 0.80 / 0.60 | 0.56 / 0.57 |
| 1_capa_128_swish | 0.71 / 0.44 | 0.34 / 0.83 | 1.00 / 0.70 | 0.00 / 0.87 | 0.69 / 0.47 | 0.83 / 0.66 | 0.60 / 0.54 |
| 1_capa_128_elu | 0.69 / 0.40 | 0.37 / 0.77 | 1.00 / 0.80 | 0.07 / 0.87 | 0.71 / 0.60 | 0.83 / 0.71 | 0.56 / 0.57 |
| 1_capa_128_tanh | 0.69 / 0.31 | 0.37 / 0.89 | 1.00 / 0.80 | 0.00 / 0.73 | 0.71 / 0.40 | 0.83 / 0.69 | 0.52 / 0.54 |
| combo_1_capas | 0.74 / 0.44 | 0.63 / 1.00 | 0.70 / 0.30 | 0.00 / 0.33 | 0.89 / 0.72 | 0.83 / 0.86 | 0.52 / 0.74 |
| combo_0_capas | 0.66 / 0.51 | 0.71 / 1.00 | 0.80 / 0.30 | 0.00 / 0.33 | 0.89 / 0.72 | 0.80 / 0.83 | 0.52 / 0.51 |

## Como leerla

**Ruido.** Entre semillas, la F1 macro en val varia ±0,02-0,04. Pero ese no es
todo el ruido: el bootstrap de las 55 fotos de val da una desviacion de
**0,059** para la F1 del baseline, y las semillas no lo ven (todas las
variantes usan la misma val). Una diferencia de 0,04 en val cabe en ese ruido.

1. **El baseline actual esta subentrenado.** Su early stopping casi nunca
   corta (19,6 de 20 epocas): para por el tope, no por paciencia. Con 224
   fotos y lote 32, 20 epocas son 140 pasos. Subir el tope a 60 es lo unico
   de la etapa 1 que mejora de forma consistente (`parada_60` +0,028,
   `sin_parada_60` +0,054, y tambien en test). Coincide con la FICHA: el
   modelo instalado entrena 38 epocas sobre 9 copias de train+val.
2. **Early stopping por `val_loss` corta antes de lo que conviene a la F1.**
   Con tope 60, para en 31,8 de media y queda 0,026 bajo las 60 fijas. Con 55
   fotos en val, `val_loss` es una senal ruidosa para parar. Con tope 20 da lo
   mismo con o sin parada (+0,003).
3. **Dropout: sin efecto medible.** De 0,2 a 0,5, la diferencia va de +0,003 a
   -0,012 (`dropout_0.5` esta 0,012 abajo, de forma consistente pero chica).
4. **Capas ocultas:** 1 capa de 128 da +0,04 en val, pero con ee 0,023 no pasa
   el veredicto. 2 capas empeoran (-0,014). Por unidades: 64 empeora; 256 y
   512 no ganan a 128, y 512 es inestable (desv 0,062, para en 7,8 epocas).
   Activaciones: relu, gelu, swish y elu empatan (0,467-0,471) y tanh queda
   algo abajo (0,450). `swish` pasa el veredicto por poco (+0,038, ee 0,018),
   pero no se distingue de relu (0,468 contra 0,471): no es una mejora de la
   activacion, es la capa oculta.
5. **Sin aumento sale mejor en val limpia (+0,044) y en test, pero hunde
   `acropaquia` en test (0,75 -> 0,25, n = 4)** y `linea_mees` (0,87 -> 0,53,
   n = 3). Ademas val y test son fotos limpias: no miden lo que el aumento
   protege. La ronda 2 de la FICHA (seccion 12) midio que sin aumento el
   modelo inventa mas con fotos degradadas.
6. **Las combinaciones son lo unico que supera con claridad:**
   `combo_1_capas` +0,103 (ee 0,018) y `combo_0_capas` +0,082 (ee 0,013) en
   val. Frente al ruido de muestreo de val estan a 1,4-1,7 veces el 0,059:
   es una mejora probable, no segura. Test va en la misma direccion (0,597 y
   0,558 frente a 0,483). Pero **las dos
   arrastran la caida de `acropaquia` (0,30 en test) y `linea_mees` (0,33) de
   «sin aumento».** `acropaquia` es una de las `SENALES_GRAVES`.
7. **Ninguna variante llega al modelo instalado** (F1 test 0,678): este
   experimento no usa suavizado ni entrena con train+val, y su presupuesto de
   pasos es menor.

## Conclusion

- **Lo que se sostiene:** entrenar la cabeza mas (60 epocas en vez de 20)
  mejora de forma consistente. Dropout y activacion no importan dentro de lo
  medible. 2 capas ocultas o 64 unidades empeoran.
- **Lo que no se sostiene con estos datos:** que una capa oculta mejore por si
  sola. +0,04 cabe en el ruido de val.
- **No se recomienda adoptar las combinaciones tal cual:** su ganancia viene en
  parte de quitar el aumento, que hunde `acropaquia` y deja de cubrir las fotos
  degradadas. Una variante candidata para medir despues es la que no se probo:
  **60 epocas con aumento y 1 capa oculta**, mas una prueba de robustez
  (`busqueda_clinica robustez`) antes de cambiar nada.
- `config.toml` sigue con `capas_ocultas = 0`, la cabeza original.

## Que no se corrio

- **Fine-tuning (fase 2):** fuera de alcance, porque mide la base y no la
  cabeza, y multiplicaria el costo en CPU por mucho.
- **Producto cartesiano completo:** solo el barrido de un eje a la vez y dos
  combinaciones, como se pidio.
- **Tope de mas de 60 epocas:** no se probo, aunque la tendencia sugiere que
  60 todavia no satura.
- **Robustez con fotos degradadas** de las variantes: no se midio. Todas las
  metricas son sobre fotos limpias.
- **CV por pliegues** (el metodo de `busqueda_clinica`): no se uso, porque se
  pidio elegir con val fija. Con 55 fotos en val, la CV seria mas estable.

## Tiempos (CPU Apple M1, TF 2.22.0-rc1, Keras 3.15.1)

- Embeddings: 649 s en una ejecucion sola y ~1.900 s con dos ejecuciones en
  paralelo. Son 5 semillas x 60 vistas de 224 fotos, mas val y test.
- Cabeza: 1,2-3,8 s por corrida (19 variantes x 5 semillas = 95 corridas,
  mas 1 de control de determinismo).

## Reproducir

```bash
python -I services/vision/entrenamiento/preparar_clinico.py --kaggle FUERA/Nail --salida FUERA/prep
cd services/vision
.venv/bin/python -m entrenamiento.experimentos_cabeza --dataset FUERA/prep --series FUERA/prep/series.csv --salida FUERA/exp --semillas 5
```
