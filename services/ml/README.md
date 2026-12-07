# services/ml — comparacion de modelos de ventas (entrenamiento offline)

Entrena y mide 4 modelos de pronostico de ventas mensuales (naive estacional,
estadistico de la API, LSTM, TCN) con el mismo backtest y escribe un
artefacto JSON y la tabla conjunta con el CNN de salud. Spec:
`openspec/changes/reportes-ventas-modelos-comparados/` (design.md §2-§8).

No forma parte de la imagen de la API: `torch` y `optuna` viven solo aqui.
El estadistico se importa de `services/api/app/services/reportes_ventas.py`
(un unico modulo puente, `ventas_ml/puente_api.py`); por eso no puede haber un
paquete `app` dentro de `services/ml/`.

## Instalacion (una vez por maquina)

```bash
cd services/ml
python3.14 -m venv .venv
.venv/bin/pip install --no-cache-dir -r requirements.txt \
  --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
```

El entorno ocupa ~950 MB (torch CPU). `--no-cache-dir` evita duplicarlo en
la cache de pip.

## Ejecutar

```bash
cd services/ml
.venv/bin/python -m ventas_ml --fuente sintetica
```

- `--fuente` es obligatoria: `sintetica` o `supabase`. Sin ella, o con otro
  valor, termina con error de uso y no escribe nada.
- `sintetica` genera 5 años diarios (2021-12-01 a 2026-11-30, semilla
  20261206, corte 2026-11), no lee ni escribe Supabase y no necesita ninguna
  variable de entorno.
- `supabase` **todavia no esta implementada** (tarea 3.8, espera a la base de
  0.1): hoy termina con codigo 2 sin entrenar.

Salidas:

- `salidas/entrenamiento-<fuente>-<fecha>.json`: el artefacto de design.md
  1.2 mas `fuente`. La carpeta la ignora git.
- `docs/tabla-conjunta.md`: tabla de ventas y bloque del CNN de salud, cada uno
  con sus metricas. Se sobrescribe en cada corrida: tras una corrida
  sintetica, revisar el diff antes de versionarlo.

Codigos de salida: 0 bien; 1 historia menor de 36 meses (no escribe nada);
2 uso incorrecto o fuente no implementada.

## Tiempo medido

Corrida completa `--fuente sintetica` (busqueda de 20 intentos por red,
backtest y pronostico final): **6.345 s (~1 h 46 min), pico de memoria ~380 MB**, medido el 2026-12-07 en Apple M1, 8 nucleos, 8 GB,
CPU, Python 3.14.4, torch 2.15.0. Una corrida en paralelo con otros procesos
puede tardar mas; el tiempo se imprime al final.

## Tests

```bash
cd services/ml
.venv/bin/python -m pytest -q
```

~35 s. Entrenan redes chicas de verdad para la no fuga y el determinismo; la
busqueda completa y la CLI se prueban con el entrenamiento sustituido (la
corrida real es la de arriba).

## Avisos

- **Con datos sinteticos el estadistico parte con ventaja**: la serie tiene
  casi la forma que el ajusta. Que gane una red solo demuestra que el pipeline
  funciona, no que prediga ventas reales.
- **Busqueda debil con 36 meses** (fuente `supabase` hoy): el primer origen
  interno de la busqueda entrena con 12 meses.
- Una sola semilla: con 42 pares, otra semilla podria invertir un margen
  chico. La regla del 1 % lo reduce, no lo elimina.
- Reproducible en la misma maquina y versiones; entre maquinas no se
  garantiza. `version` registra Python, torch, optuna y el commit
  (`+cambios` si habia cambios sin commitear en `services/ml/` o
  `services/api/app/`).
