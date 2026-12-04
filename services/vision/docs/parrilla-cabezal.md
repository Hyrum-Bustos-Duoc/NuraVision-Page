# Parrilla de cabezales de `estado_clinico` (2026-11-30)

> Senal orientativa para consultar con un profesional. No es un diagnostico
> medico. Metricas OOF sobre recortes web de una sola una (Kaggle
> `arthitaya/nail-dataset`, licencia «Unknown»): no dicen como se comporta el
> modelo con fotos de celular.

Spec: `openspec/changes/mejora-cabezal-cnn`. Datos crudos: `parrilla-cabezal.json`
(sin nombres de archivo). Comando:

```bash
python -m entrenamiento.busqueda_clinica parrilla --cribado ejes \
  --dataset DIR --series series.csv --salida DIR_FUERA_DEL_REPO
```

**Veredicto (regla D3, sin test, con cribado por ejes): ninguna supera a
0.1.0.** El cribado por ejes se desvia de D1 («Dos fases: cribado y
confirmacion», `design.md`), que criba la parrilla completa: ver «Limites».
0.1.0 sigue siendo el modelo de referencia; no hay variante que llevar a
`robustez` ni a `final`.

Test no entro en ninguna decision ni metrica: ni sus fotos ni sus etiquetas
llegan a la CV, a la tabla ni al veredicto. Lo unico que toca sus archivos: para
particionar, `dividir` (`datos.inventariar`) abre y hashea **todas** las
fotos, test incluido, para medir el lado minimo y detectar duplicados, igual
que en toda corrida desde 2026-11-17. No es una lectura de test en el sentido
de la FICHA: sigue con dos lecturas oficiales.

## Montaje

| Que | Valor |
|---|---|
| Dataset | `Nail.zip` sha256 `294e0f82…0064a0424` (verificado contra la FICHA el 2026-11-30), `series.csv` sha256 `5e450084…` |
| Particion | huella `b91057db6870…` (la de 0.1.0); CV de 5 pliegues por serie sobre train+val (279 fotos). Test no se carga |
| Base | MobileNetV3Small congelada, embeddings cacheados una vez por semilla (vista limpia + 8 aumentadas); solo se entrena la cabeza |
| Fijos (0.1.0) | Adam 1e-3, suavizado 0,1, pesos de clase |
| Cribado | **por ejes** (pedido del usuario el 2026-11-30, para que quepa en una sesion): desde el baseline se mueve un eje a la vez (dropout, vistas, early_stopping, capas); unidades y activacion desde 1 capa de 128 relu (o, si config.toml no los tiene, el primer valor de su lista). 15 configuraciones, semilla 20261027. **Se desvia de D1**, que criba la parrilla completa (`--cribado completo`) |
| Confirmacion | top 3 del cribado sin el baseline, mas el baseline, con las semillas 20261201-20261203, pareadas (mismos pliegues por semilla) |
| Reproduccion de 0.1.0 | fila baseline del cribado: F1 OOF 0,66513, log loss 1,05775, 38 epocas, 944.313 parametros (identico a `metadatos.json`; el codigo para si no) |
| Tiempo real | 670,75 s (11,2 min) en CPU, 8 nucleos y 8 GB, un proceso |
| Determinismo | Segunda corrida identica (615,03 s): las 27 filas y el veredicto coinciden campo por campo, sin contar los segundos |

## Cribado (semilla 20261027)

| config_id | parametros | epocas | F1 OOF | log loss | recall medio 7 senales | linea_oscura | acropaquia |
|---|---|---|---|---|---|---|---|
| `c0-d0.5-v0-es1` (baseline = 0.1.0) | 944.313 | 38 | 0,6651 | 1,0577 | 0,634 | 0,800 | 0,600 |
| `c0-d0.5-v8-es1` (con aumento) | 944.313 | 57 | 0,6510 | 1,0265 | 0,656 | 0,775 | 0,680 |
| `c0-d0.5-v0-es0` (60 epocas) | 944.313 | 60 | 0,6482 | 1,0753 | 0,627 | 0,800 | 0,520 |
| `c0-d0.3-v0-es1` | 944.313 | 45 | 0,6431 | 1,0466 | 0,627 | 0,750 | 0,560 |
| `c0-d0.4-v0-es1` | 944.313 | 40 | 0,6387 | 1,0479 | 0,618 | 0,750 | 0,560 |
| `c1-u128-tanh-d0.5-v0-es1` | 1.014.137 | 57 | 0,6362 | 1,0405 | 0,607 | 0,750 | 0,480 |
| `c2-u128-relu-d0.5-v0-es1` | 1.030.649 | 59 | 0,6312 | 1,1592 | 0,603 | 0,725 | 0,520 |
| `c1-u64-relu-d0.5-v0-es1` | 976.633 | 38 | 0,6303 | 1,0962 | 0,613 | 0,825 | 0,560 |
| `c1-u128-elu-d0.5-v0-es1` | 1.014.137 | 10 | 0,6283 | 1,0659 | 0,611 | 0,900 | 0,560 |
| `c0-d0.2-v0-es1` | 944.313 | 33 | 0,6242 | 1,0454 | 0,615 | 0,725 | 0,600 |
| `c1-u512-relu-d0.5-v0-es1` | 1.239.161 | 8 | 0,6219 | 1,1126 | — | — | — |
| `c1-u256-relu-d0.5-v0-es1` | 1.089.145 | 12 | 0,6130 | 1,1318 | — | — | — |
| `c1-u128-swish-d0.5-v0-es1` | 1.014.137 | 22 | 0,6088 | 1,1212 | — | — | — |
| `c1-u128-relu-d0.5-v0-es1` | 1.014.137 | 22 | 0,6087 | 1,1081 | — | — | — |
| `c1-u128-gelu-d0.5-v0-es1` | 1.014.137 | 22 | 0,5939 | 1,1076 | — | — | — |

(— : en `parrilla-cabezal.json`.) Ninguna variante del cribado supera al
baseline; ninguna cabeza con capa oculta entra en el top 3.

## Confirmacion (pareada, semillas nuevas)

| config_id | F1 OOF 20261201 / 02 / 03 | Δ F1 vs baseline por semilla | F1 medio | motivos de rechazo |
|---|---|---|---|---|
| baseline `c0-d0.5-v0-es1` | 0,6185 / 0,6125 / 0,6520 | — | 0,6277 | — |
| `c0-d0.5-v8-es1` | 0,6161 / 0,6381 / 0,6432 | -0,002 / +0,026 / -0,009 | 0,6325 | semillas 20261201 y 20261203 bajo 0,01; recall medio de `linea_beau` 0,692 -> 0,642 y `onicolisis` 0,722 -> 0,706 |
| `c0-d0.3-v0-es1` | 0,6232 / 0,6014 / 0,6404 | +0,005 / -0,011 / -0,012 | 0,6217 | las 3 semillas bajo 0,01; `linea_oscura`, `linea_mees` y `una_terry` bajan |
| `c0-d0.5-v0-es0` | 0,6055 / 0,5910 / 0,6389 | -0,013 / -0,021 / -0,013 | 0,6118 | las 3 semillas bajo 0,01; `acropaquia` 0,533 -> 0,467 y otras 3 bajan |

El F1 OOF del propio baseline va de 0,6125 a 0,6651 segun la semilla: la
variacion entre semillas (0,05) es mayor que cualquier diferencia entre
variantes. La confirmacion hace su trabajo: la mejor del cribado sin capa
oculta (con aumento) gana en una semilla y pierde en dos.

## Limites de esta corrida

- **El cribado por ejes no ve interacciones.** La parrilla completa (656
  configuraciones, 328 curvas) se empezo y se corto a las 72 filas para
  acelerar. En esas 72 filas (sin confirmar) habia dos combinaciones por
  encima del baseline en la semilla del cribado: `c0-d0.3-v8-es0` 0,6774 y
  `c1-u64-relu-d0.4-v8-es0` 0,6728 (+0,012 y +0,008). Por eso «ninguna supera
  a 0.1.0» vale para el cribado por ejes, no para la parrilla completa. El
  ruido medido (0,05 entre semillas) hace probable que tampoco pasaran la
  confirmacion, pero no se comprobo.
- **Costo de la parrilla completa:** ~23 s por curva medidos en este equipo,
  328 curvas -> ~2,1 h de cribado, mas ~6 min de confirmacion. Opcion:
  `--cribado completo`. En paralelo no se gana: con 6 procesos 1,5x, y con 4
  se agoto la memoria (8 GB).
- Una semilla de cribado y 3 de confirmacion; 279 fotos con 15-42 por clase.
- Las 5 activaciones exportan a `.tflite` float16 y corren en
  `ai-edge-litert` 2.3.0 con max|dif| de probabilidad <= 0,05 (tests).
