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
.venv/bin/python -m ventas_ml --fuente sintetica   # o --fuente supabase
```

- `--fuente` es obligatoria: `sintetica` o `supabase`. Sin ella, o con otro
  valor, termina con error de uso y no escribe nada.
- `sintetica` genera 5 años diarios (2021-12-01 a 2026-11-30, semilla
  20261206, corte 2026-11), no lee ni escribe Supabase y no necesita ninguna
  variable de entorno. Sirve para probar que todo funciona.
- `supabase` usa las ventas reales del estudio (ver el runbook de abajo).

Salidas:

- `salidas/entrenamiento-<fuente>-<fecha>.json`: el artefacto de design.md
  1.2 mas `fuente`. La carpeta la ignora git. Con `supabase` solo aparece si
  el resultado **no** se pudo guardar en la base (sin service role, o la
  insercion fallo).
- `tabla-conjunta.md`: tabla de ventas y bloque del CNN de salud, cada uno
  con sus metricas. Con `sintetica` se sobrescribe `docs/tabla-conjunta.md`
  (versionado). Con `supabase` se escribe en `salidas/tabla-conjunta.md`
  (ignorado por git) y `docs/` no se toca, para no dejar cifras de ventas
  reales en el repositorio. No editarlo a mano: los cambios van en
  `ventas_ml/tabla_conjunta.py`.

Codigos de salida:

| Codigo | Que paso | Que quedo escrito |
|---|---|---|
| 0 | bien | la fila en la base, o el JSON local si no habia service role |
| 1 | historia menor de 36 meses | nada |
| 2 | uso incorrecto o faltan variables de entorno para leer | nada |
| 3 | no se pudo leer Supabase, o los dias no cuadran con los meses | nada |
| 4 | el entrenamiento termino pero la insercion fallo | el JSON local |

## Runbook: corrida mensual con datos reales

**Quien y cuando:** una persona del equipo, una vez al mes, **despues del dia
1** (cuando cierra el mes). No la empieces el ultimo dia del mes: si termina
ya en el mes siguiente, el resultado nace viejo y el panel lo marca
`obsoleto`. Si se corrige una venta de un mes cerrado, hay que volver a
correrla.

Pasos, en este orden:

1. **La base tiene la migracion 0028** (`supabase/migrations/
   0028_ventas_diarias_entrenamientos.sql`). Solo la primera vez. Sin ella la
   corrida termina con codigo 3 y un mensaje de que no encuentra
   `ventas_diarias`.
2. **Entorno instalado** (seccion Instalacion; una vez por maquina).
3. **Variables de entorno** en la misma terminal (los valores nunca van al
   repo, a la linea de comandos de otro programa ni a un chat):

   | Variable | Para que | De donde sale |
   |---|---|---|
   | `SUPABASE_URL` | el proyecto | Supabase, Project Settings -> API (la misma que usa la API) |
   | `SUPABASE_ANON_KEY` | identificar el proyecto al leer | el mismo lugar (es publica, la misma del front) |
   | `SUPABASE_ACCESS_TOKEN` | **leer** las ventas como personal | ver abajo |
   | `SUPABASE_SERVICE_ROLE_KEY` | **guardar** el resultado | Project Settings -> API. Secreta |

   Se usan dos credenciales porque las funciones de ventas solo responden a
   una sesion del personal (`es_staff()` mira la sesion), y la service role no
   es una sesion: con ella la lectura da 42501. La service role solo se usa
   para el INSERT final.

   **Como sacar `SUPABASE_ACCESS_TOKEN`:** entra al panel web con una cuenta
   del personal; abre las herramientas del navegador (F12) -> Application ->
   Local Storage -> la clave `sb-<proyecto>-auth-token` -> copia el valor de
   `access_token`. Dura ~1 hora, pero solo se usa en el primer minuto de la
   corrida: basta con que este vigente al empezar.

   Para escribirlas sin que queden en el historial de la terminal:

   ```bash
   read -rs SUPABASE_ACCESS_TOKEN && export SUPABASE_ACCESS_TOKEN
   read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
   export SUPABASE_URL=https://<proyecto>.supabase.co SUPABASE_ANON_KEY=<clave publica>
   ```

   Sin `SUPABASE_SERVICE_ROLE_KEY` la corrida igual funciona: deja el JSON
   local y termina con 0, pero el panel no vera el resultado.
4. **Correr** (deja la maquina enchufada y sin suspender). Tarda como mucho
   ~1 h 46 min (medido con la sintetica, que tiene mas dias; ver abajo):

   ```bash
   cd services/ml
   .venv/bin/python -m ventas_ml --fuente supabase
   ```

   El corte es el mes anterior al mes en curso (hora de Chile), igual que el
   panel. Si termina con codigo 4, el JSON de `salidas/` tiene el resultado:
   arregla la causa que se imprimio y avisa al equipo (no hay comando para
   reinsertarlo; se puede pegar en el SQL editor de Supabase).
5. **Comprobar** en el SQL editor de Supabase que llego la fila:

   ```sql
   select id, entrenado_en, corte, version from public.entrenamientos_ventas
   order by entrenado_en desc limit 1;
   ```

6. **Ver el panel**: Reportes -> Ventas -> Actualizar. La comparacion muestra
   la hora `entrenado_en` de esta corrida. Una red puede salir sin metricas si
   fallo al entrenar: queda asi en la fila, no es un error del panel. Si sale
   `obsoleto`, la serie cambio desde que se entreno (otro mes, o una venta
   corregida): vuelve al paso 3.

Fuera de alcance: **no hay automatizacion** (cron, CI ni boton en el panel).
El boton «Actualizar» del panel solo vuelve a leer la tabla; no entrena.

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
