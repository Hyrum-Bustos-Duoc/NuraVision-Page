# experimentos-cabezal-clinico Specification

## Purpose
Comparar, con la partición y el protocolo de `estado_clinico` 0.1.0,
cabezales con capas ocultas frente al cabezal lineal actual, y decidir con una
regla fijada antes de correr si alguno se adopta. Sin leer test para elegir.

## Requirements

### Requirement: Cabezal con capas ocultas
La búsqueda clínica SHALL construir el cabezal como `Dropout(dropout)`, seguido de `capas_ocultas` bloques `Dense(unidades, activacion) → Dropout(dropout)`, seguido de `Dense(9, softmax)`. Con `capas_ocultas = 0` el modelo MUST ser idéntico al de 0.1.0. El mismo cabezal SHALL usarse en la CV sobre embeddings, en el fine-tuning (etapa 3), en `robustez` y en el modelo exportado por `final`, transfiriendo los pesos de **todas** sus capas. La temperatura SHALL seguir plegada solo en la última Dense.

#### Scenario: Reproduce 0.1.0
- **WHEN** se corre la búsqueda con la partición de huella `b91057db…`, semilla 20261027, `capas_ocultas = 0`, `dropout = 0.5`, `vistas = 0`, LR 1e-3, suavizado 0,1 y pesos de clase
- **THEN** la fila da F1 macro OOF 0,66513 y log loss OOF 1,05775 (a 5 decimales), 38 épocas y 944.313 parámetros

#### Scenario: Reproduce 0.1.0 sin dataset
- **WHEN** sobre embeddings sintéticos fijos se entrena el cabezal con `capas_ocultas = 0` con el código anterior y con el nuevo, misma semilla
- **THEN** las probabilidades OOF coinciden exactamente (max|dif| = 0)

#### Scenario: Conteo de parámetros con capa oculta
- **WHEN** se construye el modelo con MobileNetV3Small, `capas_ocultas = 1`, `unidades = 128`
- **THEN** tiene 1.014.137 parámetros

#### Scenario: Exportado igual a lo validado
- **WHEN** `final` exporta un cabezal de 1 o 2 capas ocultas
- **THEN** base + cabezal reproduce el cabezal sobre embeddings con max|dif| ≤ 1e-4, igual que hoy con 0 capas, y el `.tflite` tiene entrada (1, 224, 224, 3) y salida (1, 9) float32

#### Scenario: Fine-tuning con capas ocultas
- **WHEN** la etapa 3 parte de un cabezal de 2 capas ocultas
- **THEN** antes de la primera época de fine-tuning el modelo completo da las mismas probabilidades que el cabezal sobre embeddings (max|dif| ≤ 1e-4)

### Requirement: Activaciones exportables
Cada valor de `activacion` en la parrilla SHALL poder exportarse como `.tflite` float16 por el camino de `final` y ejecutarse con la versión de `ai-edge-litert` fijada en `services/api/requirements.txt` (2.3.0). Una activación que no cumpla MUST salir de la parrilla con su motivo escrito en la cabecera de la tabla; no puede fallar en silencio ni durante la corrida.

#### Scenario: Cada activación corre en el intérprete del servicio
- **WHEN** se exporta un modelo de 1 capa oculta de 64 unidades con pesos aleatorios para cada una de `relu`, `gelu`, `swish`, `elu`, `tanh`
- **THEN** cada `.tflite` carga en `ai-edge-litert` 2.3.0 y sus probabilidades difieren de Keras en ≤ `max_dif_probabilidad` (0,05)

### Requirement: Validación de la configuración del cabezal
La carga de `config.toml` SHALL rechazar, con un mensaje que nombre la clave, valores fuera del dominio de `design.md` (contrato de `[busqueda_clinica]`) y claves desconocidas.

#### Scenario: Activación desconocida
- **WHEN** `activacion` incluye `"sigmoid"`
- **THEN** la carga falla y el mensaje nombra `activacion` y `sigmoid`

#### Scenario: Valores fuera de rango
- **WHEN** `capas_ocultas` incluye `-1`, o `unidades` incluye `0`, o `dropout` incluye `1.0`
- **THEN** la carga falla nombrando la clave

#### Scenario: Semillas de confirmación inválidas
- **WHEN** `semillas_confirmacion` repite un valor o incluye 20261027
- **THEN** la carga falla

#### Scenario: Configuración del repositorio
- **WHEN** se carga el `config.toml` del repositorio
- **THEN** carga sin error y las tareas `forma` y `estado` no cambian

### Requirement: Parrilla en dos fases
El arnés SHALL correr el cribado (toda la parrilla con la semilla 20261027 y los pliegues de 0.1.0) y después la confirmación (las 3 mejores del cribado por F1 macro OOF, desempate por menor log loss, sin contar el baseline, más el baseline, con cada una de las 3 `semillas_confirmacion`). Con `capas_ocultas = 0`, `unidades` y `activacion` MUST NOT cruzarse. Antes de entrenar SHALL imprimir el número de configuraciones y de entrenamientos de cabezal. La semilla de entrenamiento SHALL cambiar inicialización, orden, sorteo de vistas y pliegues, y MUST NOT cambiar la partición train+val / test.

#### Scenario: Tamaño del cribado sin early stopping
- **WHEN** se lanza el cribado con la parrilla de `design.md` y una sola opción de `early_stopping`
- **THEN** imprime 328 configuraciones y 1.640 entrenamientos antes de entrenar el primero, y la tabla termina con 328 filas de cribado

#### Scenario: La partición no depende de la semilla
- **WHEN** termina la confirmación
- **THEN** todas las filas llevan la misma huella de partición que 0.1.0

#### Scenario: Comparación pareada
- **WHEN** en la confirmación se corren el baseline y una variante con la misma semilla
- **THEN** ambos se evalúan con los mismos índices de pliegue

#### Scenario: Test no se lee
- **WHEN** se corren cribado y confirmación con las imágenes de test ilegibles (borradas o sin permiso de lectura)
- **THEN** ambas fases terminan sin error

#### Scenario: Salida dentro del repositorio
- **WHEN** la carpeta de salida está dentro del repositorio
- **THEN** el arnés se niega a correr, igual que `buscar`

### Requirement: Tabla comparativa
El arnés SHALL escribir, tras cada corrida, una tabla legible y su versión legible por máquina con una fila por (configuración, semilla) y las claves del contrato de `design.md`. La cabecera SHALL llevar la huella de la partición, el `[aumento]` usado y la fecha. La tabla MUST NOT contener métricas de test.

#### Scenario: Columnas
- **WHEN** termina una corrida
- **THEN** su fila tiene accuracy, precisión, recall y F1 macro OOF, log loss, recall OOF de las 9 clases, parámetros, épocas efectivas, semilla, repetición y fase

#### Scenario: Interrupción
- **WHEN** el proceso se corta tras la corrida N
- **THEN** la tabla en disco tiene las N filas terminadas

### Requirement: Regla de adopción
Tras la confirmación, el código SHALL emitir un veredicto con la regla D3 de `design.md`: «se adopta `config_id`» o «ninguna supera a 0.1.0», con el motivo de rechazo de cada candidata. MUST NOT leer test.

#### Scenario: Gana en las tres semillas
- **WHEN** una candidata supera al baseline en F1 OOF por 0,012, 0,011 y 0,010 en las tres semillas y ningún recall medio de las 7 señales baja
- **THEN** el veredicto la adopta (sujeto a `robustez`)

#### Scenario: Falla una semilla
- **WHEN** una candidata supera por 0,020, 0,020 y 0,009
- **THEN** se rechaza con el motivo «semilla 20261203: +0,009 < 0,01»

#### Scenario: Baja el recall de una señal
- **WHEN** una candidata supera por ≥ 0,01 en las tres semillas pero el recall medio de `onicolisis` baja de 0,524 a 0,500
- **THEN** se rechaza nombrando `onicolisis`

#### Scenario: Desempate
- **WHEN** dos candidatas cumplen con el mismo F1 OOF medio
- **THEN** se adopta la de menos parámetros

#### Scenario: Robustez la descarta
- **WHEN** la adoptada pasa por `robustez` y el aumento elegido tiene `peor_precision` 0,84
- **THEN** el veredicto final es «ninguna supera a 0.1.0» con ese motivo
