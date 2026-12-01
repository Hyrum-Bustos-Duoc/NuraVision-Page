"""Busqueda de hiperparametros y modelo final de `estado_clinico`.

  python -m entrenamiento.busqueda_clinica buscar   --dataset DIR --series CSV --salida DIR
  python -m entrenamiento.busqueda_clinica parrilla --dataset DIR --series CSV --salida DIR  # opcional
  python -m entrenamiento.busqueda_clinica robustez --dataset DIR --series CSV --salida DIR  # opcional
  python -m entrenamiento.busqueda_clinica final    --dataset DIR --series CSV --salida DIR

Por que no basta `comparar` (modelo.py): con 350 fotos, la particion deja ~55
en val (3 a 9 por clase). Elegir hiperparametros, temperatura y umbrales con
esas fotos es elegir ruido. Aqui todo eso se decide con validacion cruzada de
5 pliegues sobre train+val, agrupada por serie y estratificada por clase, y
con las predicciones fuera de pliegue (OOF) de esas ~300 fotos. Test (la
particion de `dividir`, con sus series) no se lee hasta `final`, y `final` se
niega a correr dos veces sobre la misma salida.

- `buscar`: base congelada. Cachea los embeddings de cada arquitectura (una
  vista limpia + `vistas` aumentadas) y entrena solo la cabeza. Etapa 1 elige
  arquitectura y aumento; etapa 2, LR, dropout, suavizado y pesos de clase
  sobre las dos mejores combinaciones (arquitectura, vistas) de la etapa 1.
  Etapa 3 prueba fine-tuning de la mejor cabeza. Cada
  corrida queda en busqueda.json y busqueda.md.
- `parrilla`: cabezas con capas ocultas contra la de 0.1.0, en dos fases
  (cribado y confirmacion con semillas nuevas) y regla de adopcion D3
  (openspec/changes/mejora-cabezal-cnn). Escribe parrilla.json y parrilla.md.
  Si adopta una variante, robustez y final la usan en lugar de la de buscar.
- `robustez`: para la cabeza ganadora compara sin aumento, el [aumento] de
  config.toml (id "geometrico", ver AUMENTOS) y degradaciones de celular (entrenamiento/degradaciones.py), midiendo en CV
  copias degradadas de train+val. Escribe robustez.json y robustez.md.
- `final`: reentrena la ganadora con train+val y el numero de epocas elegido en
  CV, ajusta la temperatura y los umbrales con las OOF, mide test una vez,
  cuantiza si no degrada y exporta con modelo._exportar. Si existe
  robustez.json, usa su aumento y calibra sobre la mezcla limpia + degradadas.
"""

import argparse
import datetime
import json
import statistics
import time
from itertools import product
from pathlib import Path

import keras
import numpy as np
import tensorflow as tf

from . import datos, degradaciones as dg, metricas, modelo
from .__main__ import _particionar
from .config import RUTA_POR_DEFECTO, TAREA_CLINICA, cargar_config, exigir_fuera_del_repo, lado_minimo

# Variantes de exportacion, de menor a mayor tamano. Se queda la primera que
# no degrada (ver _elegir_variante).
VARIANTES = ("int8_dinamica", "float16", "float32")
# Separacion de semillas entre sorteos de vistas. Cualquier valor > 5 (las 6
# capas de modelo._aumento) sirve; 100 deja margen para agregar capas.
SALTO_SEMILLA = 100


# --- datos -------------------------------------------------------------------

def _grupos(manifiesto: dict) -> tuple[list[dict], list[dict]]:
    pool = [a for a in manifiesto["archivos"] if a["particion"] in ("train", "val")]
    test = [a for a in manifiesto["archivos"] if a["particion"] == "test"]
    return pool, test


def _imagenes(raiz: Path, items: list[dict], lado: int) -> np.ndarray:
    return np.stack([datos.cargar_imagen(raiz / i["archivo"], lado) for i in items])


def _base(arq: str, lado: int) -> keras.Model:
    return getattr(keras.applications, arq)(include_top=False, weights="imagenet",
                                           input_shape=(lado, lado, 3), pooling="avg")


def _embeber(base: keras.Model, x: np.ndarray, aumento=None) -> np.ndarray:
    lotes = []
    for i in range(0, len(x), 32):
        xb = tf.constant(x[i:i + 32], tf.float32)
        lotes.append(base(aumento(xb, training=True) if aumento else xb, training=False).numpy())
    return np.concatenate(lotes)


def embeddings(arq: str, x: np.ndarray, vistas: int, cfg: dict, aumento: str = "geometrico",
               repeticion: int = 0) -> np.ndarray:
    """(1 + vistas, n, d): vista 0 limpia; el resto con el aumento geometrico de
    config.toml o con degradaciones de celular (degradaciones.aleatoria).
    `repeticion` cambia solo el sorteo de las vistas (0 = el del modelo final)."""
    keras.backend.clear_session()
    modelo.fijar_determinismo(cfg["semilla"])
    base, semilla = _base(arq, cfg["imagen"]["lado"]), cfg["semilla"]
    # Cada aumento usa 6 semillas consecutivas (modelo._aumento): con +1 por
    # repeticion, la rotacion de un sorteo compartiria semilla con el volteo del
    # siguiente.
    geometrico = modelo._aumento(cfg["aumento"], semilla + SALTO_SEMILLA * repeticion)
    salida = [_embeber(base, x)]
    for v in range(1, 1 + vistas):
        if aumento == "degradacion":
            s = (semilla, repeticion, v)
            xv = np.stack([dg.degradar(im, dg.aleatoria((*s, i)), (*s, i)) for i, im in enumerate(x)])
            salida.append(_embeber(base, xv))
        else:
            salida.append(_embeber(base, x, geometrico))
    return np.stack(salida)


def conjuntos_degradados(arq: str, x: np.ndarray, cfg: dict) -> tuple[dict, dict]:
    """Embeddings y brillo de cada nivel fijo de degradaciones.NIVELES. Solo se
    llama con fotos de train+val: test nunca se degrada ni se usa para elegir."""
    keras.backend.clear_session()
    modelo.fijar_determinismo(cfg["semilla"])
    base, emb, brillo = _base(arq, cfg["imagen"]["lado"]), {}, {}
    for nombre, params in dg.NIVELES.items():
        # Semilla de 3 componentes: las vistas de aumento usan 4 y no se cruzan.
        xd = np.stack([dg.degradar(im, params, (cfg["semilla"], 0, i)) for i, im in enumerate(x)])
        emb[nombre] = _embeber(base, xd)
        brillo[nombre] = np.array([dg.brillo(im) for im in xd])
    return emb, brillo


# --- cabeza sobre embeddings --------------------------------------------------

def _forma(p: dict) -> dict:
    """Argumentos de modelo.cabeza. Las corridas de buscar y los busqueda.json
    anteriores al 2026-11-30 no tienen capas_ocultas: son 0 capas, la cabeza
    de 0.1.0."""
    c = p.get("capas_ocultas", 0)
    return {"capas_ocultas": c, **({"unidades": p["unidades"], "activacion": p["activacion"]} if c else {})}


def _params(g: dict) -> dict:
    """Hiperparametros de cabeza de una corrida, con las claves de la forma
    siempre presentes (None si no aplican): van a robustez.json y a
    metadatos.json, y ahi deben decir que cabeza se uso."""
    f = _forma(g)
    return {**{k: g[k] for k in ("vistas", "lr", "dropout", "suavizado", "pesos_clase")},
            "capas_ocultas": f["capas_ocultas"], "unidades": f.get("unidades"), "activacion": f.get("activacion"),
            "early_stopping": g.get("early_stopping", True)}


def _cabeza(d: int, n_clases: int, p: dict) -> keras.Model:
    """La cabeza de modelo.cabeza (mismas capas, en el mismo orden del grafo:
    _modelo_completo copia los pesos capa a capa) sobre embeddings.

    No llama a modelo.cabeza por el orden de CREACION: Keras 3 sortea la
    inicializacion segun cuantas capas con semilla se crearon antes, y la
    cabeza con la que se entreno 0.1.0 creaba la Dense de salida antes que el
    Dropout (`Dense(...)(Dropout(...)(x))` evalua primero el Dense). Con el
    orden de modelo.cabeza, el baseline daba otras probabilidades y no
    reproducia F1 OOF 0,66513 (test_parrilla.py)."""
    entrada = keras.Input((d,))
    salida = keras.layers.Dense(n_clases, activation="softmax")
    x = keras.layers.Dropout(p["dropout"])(entrada)
    forma = _forma(p)
    for _ in range(forma["capas_ocultas"]):
        x = keras.layers.Dropout(p["dropout"])(keras.layers.Dense(forma["unidades"], activation=forma["activacion"])(x))
    return keras.Model(entrada, salida(x))


def entrenar_cabeza(emb: np.ndarray, y: np.ndarray, idx_tr, idx_ev, p: dict, cfg: dict, epocas: int):
    """Entrena con las vistas de idx_tr y devuelve (cabeza, probs de idx_ev en
    cada epoca: (epocas, len(idx_ev), n_clases)). Sin early stopping por
    pliegue: la epoca se elige despues con la curva media de todos los
    pliegues, para no usar el pliegue evaluado para decidir cuando parar."""
    keras.backend.clear_session()
    modelo.fijar_determinismo(cfg["semilla"])
    n_clases = len(cfg["tareas"][TAREA_CLINICA]["clases"])
    # Cada epoca recorre siempre 1 + max(vistas) copias (repitiendo las vistas
    # que haya): asi una epoca da los mismos pasos con o sin aumento y el tope
    # de epocas no castiga a la configuracion sin aumento (2026-11-17: sin
    # esto, vistas = 0 llegaba al tope de 60 epocas sin converger).
    copias = np.arange(1 + max(cfg["busqueda_clinica"]["vistas"])) % (1 + p["vistas"])
    x = emb[copias][:, idx_tr].reshape(-1, emb.shape[-1])
    yt = np.tile(y[idx_tr], len(copias))
    pesos = datos.pesos_de_clase(list(y[idx_tr]), n_clases) if p["pesos_clase"] else None
    sw = np.array([pesos[int(k)] for k in yt]) if pesos else None
    cab = _cabeza(emb.shape[-1], n_clases, p)
    cab.compile(keras.optimizers.Adam(p["lr"]),
                keras.losses.CategoricalCrossentropy(label_smoothing=p["suavizado"]))
    curva = []
    registro = keras.callbacks.LambdaCallback(
        on_epoch_end=lambda e, logs: curva.append(cab.predict(emb[0, idx_ev], verbose=0)) if len(idx_ev) else None)
    cab.fit(x, keras.utils.to_categorical(yt, n_clases), sample_weight=sw, batch_size=cfg["busqueda_clinica"]["lote"],
            epochs=epocas, shuffle=True, verbose=0, callbacks=[registro])
    return cab, np.stack(curva) if curva else None


def _resumen_cv(curvas: np.ndarray, y: np.ndarray, clases: list[str], early_stopping: bool = True) -> dict:
    """curvas: (epocas, n, clases) OOF. Con early_stopping, epoca = la de menor
    log loss media (parada a nivel de CV, nunca por pliegue: eso decidiria
    cuando parar con las fotos que se evaluan); sin el, la ultima (Q1 = a de
    openspec/changes/mejora-cabezal-cnn)."""
    ll = -np.log(np.clip(curvas[:, np.arange(len(y)), y], 1e-12, None)).mean(axis=1)
    e = int(np.argmin(ll)) if early_stopping else len(curvas) - 1
    m = metricas.metricas(y, curvas[e].argmax(axis=1), clases)
    return {"epocas": e + 1, "log_loss": float(ll[e]), "accuracy": m["accuracy"], "f1_macro": m["f1_macro"],
            "precision_macro": m["precision_macro"], "recall_macro": m["recall_macro"],
            "recall_por_clase": {c: v["recall"] for c, v in m["por_clase"].items()}}


def cv_cabeza(emb, y, folds, p, cfg, clases) -> tuple[dict, np.ndarray]:
    epocas = cfg["busqueda_clinica"]["epocas_max_cabeza"]
    curvas = np.zeros((epocas, len(y), len(clases)))
    for tr, ev in folds:
        curvas[:, ev] = entrenar_cabeza(emb, y, tr, ev, p, cfg, epocas)[1]
    return _resumen_cv(curvas, y, clases, p.get("early_stopping", True)), curvas


# --- fine-tuning ---------------------------------------------------------------

def _modelo_completo(arq: str, cab: keras.Model, cfg: dict, p: dict) -> tuple[keras.Model, keras.Model]:
    """modelo.construir con los pesos de TODAS las capas de la cabeza entrenada
    sobre embeddings (con capas ocultas, copiar solo la ultima Dense dejaria
    las ocultas con pesos aleatorios)."""
    m, base = modelo.construir(arq, len(cfg["tareas"][TAREA_CLINICA]["clases"]), cfg["imagen"]["lado"],
                               p["dropout"], **_forma(p))
    # m: Input, base y las capas de modelo.cabeza; cab: Input y las mismas, en el mismo orden.
    for destino, origen in zip(m.layers[2:], cab.layers[1:], strict=True):
        destino.set_weights(origen.get_weights())
    return m, base


def entrenar_ft(arq, cab, x, y, idx_tr, idx_ev, p, cfg, epocas):
    """Fase 2 de modelo.entrenar (ultimas `capas` de la base, BatchNorm
    congelada) partiendo de la cabeza ya entrenada, con aumento en linea."""
    m, base = _modelo_completo(arq, cab, cfg, p)
    base.trainable = True
    limite = len(base.layers) - p["ft_capas"]
    for i, capa in enumerate(base.layers):
        capa.trainable = i >= limite and not isinstance(capa, keras.layers.BatchNormalization)
    n_clases = len(cfg["tareas"][TAREA_CLINICA]["clases"])
    aumento = modelo._aumento(cfg["aumento"], cfg["semilla"])
    pesos = datos.pesos_de_clase(list(y[idx_tr]), n_clases) if p["pesos_clase"] else {k: 1.0 for k in range(n_clases)}
    ds = (tf.data.Dataset.from_tensor_slices((x[idx_tr], keras.utils.to_categorical(y[idx_tr], n_clases),
                                              np.array([pesos[int(k)] for k in y[idx_tr]], np.float32)))
          .shuffle(len(idx_tr), seed=cfg["semilla"]).batch(cfg["entrenamiento"]["lote"])
          .map(lambda a, b, c: (aumento(tf.cast(a, tf.float32), training=True), b, c)))
    m.compile(keras.optimizers.Adam(p["ft_lr"]), keras.losses.CategoricalCrossentropy(label_smoothing=p["suavizado"]))
    curva = []
    registro = keras.callbacks.LambdaCallback(
        on_epoch_end=lambda e, logs: curva.append(m.predict(x[idx_ev].astype(np.float32), verbose=0)) if len(idx_ev) else None)
    m.fit(ds, epochs=epocas, verbose=0, callbacks=[registro])
    return m, np.stack(curva) if curva else None


# --- buscar --------------------------------------------------------------------

def _corrida(etapa: str, arq: str, p: dict, r: dict, segundos: float) -> dict:
    return {"etapa": etapa, "arquitectura": arq, **p, **r, "segundos": round(segundos, 1)}


def buscar(cfg: dict, manifiesto: dict, raiz: Path, salida: Path) -> list[dict]:
    b, clases, semilla = cfg["busqueda_clinica"], manifiesto["clases"], cfg["semilla"]
    pool, _ = _grupos(manifiesto)
    y = np.array([clases.index(i["clase"]) for i in pool])
    folds = datos.pliegues(pool, clases, b["pliegues"], semilla)
    x = _imagenes(raiz, pool, cfg["imagen"]["lado"])
    base_p = {"vistas": 0, "lr": b["lr"][0], "dropout": b["dropout"][0], "suavizado": b["suavizado"][0],
              "pesos_clase": b["pesos_clase"][0]}
    corridas, cache = [], {}

    def correr(etapa, arq, p):
        t0 = time.perf_counter()
        r, _ = cv_cabeza(cache[arq], y, folds, p, cfg, clases)
        corridas.append(_corrida(etapa, arq, p, r, time.perf_counter() - t0))
        print(f"[{etapa}] {arq} {p} -> F1 {r['f1_macro']:.3f} acc {r['accuracy']:.3f} ep {r['epocas']}", flush=True)
        _guardar(salida, manifiesto, cfg["aumento"], corridas)

    for arq in b["arquitecturas"]:
        cache[arq] = embeddings(arq, x, max(b["vistas"]), cfg)
        for v in b["vistas"]:
            correr("1-arquitectura", arq, {**base_p, "vistas": v})
    mejores = _top(corridas, "1-arquitectura", 2)
    for arq, v in ((c["arquitectura"], c["vistas"]) for c in mejores):
        for lr, do, ls, pc in product(b["lr"], b["dropout"], b["suavizado"], b["pesos_clase"]):
            p = {"vistas": v, "lr": lr, "dropout": do, "suavizado": ls, "pesos_clase": pc}
            if not any(c["arquitectura"] == arq and all(c[k] == p[k] for k in p) for c in corridas):
                correr("2-cabeza", arq, p)

    g = _top(corridas, None, 1)[0]
    p = {k: g[k] for k in base_p}
    for capas, ft_lr in product(b["ft_capas"], b["ft_lr"]):
        t0 = time.perf_counter()
        pf = {**p, "ft_capas": capas, "ft_lr": ft_lr}
        curvas = np.zeros((b["ft_epocas_max"], len(y), len(clases)))
        for tr, ev in folds:
            cab, _ = entrenar_cabeza(cache[g["arquitectura"]], y, tr, [], p, cfg, g["epocas"])
            curvas[:, ev] = entrenar_ft(g["arquitectura"], cab, x, y, tr, ev, pf, cfg, b["ft_epocas_max"])[1]
        r = _resumen_cv(curvas, y, clases)
        corridas.append(_corrida("3-fine-tuning", g["arquitectura"], {**pf, "epocas_cabeza": g["epocas"]}, r,
                                 time.perf_counter() - t0))
        print(f"[3-fine-tuning] {pf} -> F1 {r['f1_macro']:.3f} acc {r['accuracy']:.3f} ep {r['epocas']}", flush=True)
        _guardar(salida, manifiesto, cfg["aumento"], corridas)
    return corridas


def _top(corridas: list[dict], etapa: str | None, n: int) -> list[dict]:
    """Mayor F1 macro OOF; empate, menor log loss. Nunca mira test."""
    cand = [c for c in corridas if etapa is None or c["etapa"] == etapa]
    return sorted(cand, key=lambda c: (-c["f1_macro"], c["log_loss"]))[:n]


def ganadora(corridas: list[dict], margen: float) -> dict:
    """La mejor cabeza sobre base congelada, salvo que el mejor fine-tuning la
    supere en F1 macro OOF por mas de `margen`: el fine-tuning agrega una etapa
    y un modelo distinto, y solo se justifica si mueve el resultado."""
    cabeza = _top([c for c in corridas if c["etapa"] != "3-fine-tuning"], None, 1)[0]
    ft = _top(corridas, "3-fine-tuning", 1)
    return ft[0] if ft and ft[0]["f1_macro"] > cabeza["f1_macro"] + margen else cabeza


# --- robustez ------------------------------------------------------------------

# "geometrico" es el id historico del [aumento] de config.toml (capas de Keras):
# ya incluia contraste y desde el 2026-11-30 tambien brillo, asi que se solapa
# con "degradacion" en el brillo. No se renombra para no romper los
# robustez.json existentes. Son alternativas, no se combinan: la comparacion
# es "aumento de Keras" frente a "fallos de foto de celular", no geometria
# frente a fotometria.
AUMENTOS = ("ninguno", "geometrico", "degradacion")


def oof_conjuntos(emb: np.ndarray, emb_deg: dict, y, folds, p: dict, cfg: dict, epocas: int) -> dict[str, np.ndarray]:
    """Probabilidades OOF de la vista limpia y de cada copia degradada, con la
    misma cabeza por pliegue (la del pliegue que no vio esas fotos)."""
    n_clases = len(cfg["tareas"][TAREA_CLINICA]["clases"])
    salida = {k: np.zeros((len(y), n_clases)) for k in ("limpia", *emb_deg)}
    for tr, ev in folds:
        cab, _ = entrenar_cabeza(emb, y, tr, [], p, cfg, epocas)
        salida["limpia"][ev] = cab.predict(emb[0, ev], verbose=0)
        for k, e in emb_deg.items():
            salida[k][ev] = cab.predict(e[ev], verbose=0)
    return salida


def elegir_aumento(resultados: list[dict], margen: float, precision_minima: float) -> str:
    """Primero la seguridad: solo cuentan los aumentos cuya precision de las
    aceptadas no baja de `precision_minima` en ninguna degradacion. Entre esos,
    el de mayor cobertura sobre la mezcla, sin bajar la F1 macro OOF limpia mas
    de `margen` respecto del mejor de ellos. Empate: el primero de AUMENTOS.
    Si ninguno es seguro, el menos inseguro (mayor peor precision).

    La exigencia por degradacion se agrego el 2026-11-17, antes de leer test y
    despues de ver la CV: sin ella se elegia geometrico, que en la foto de poca
    luz acepta con precision 0,785 (inventa 1 de cada 5)."""
    seguros = [r for r in resultados if r["peor_precision"] >= precision_minima]
    if not seguros:
        return max(resultados, key=lambda r: r["peor_precision"])["aumento"]
    tope = max(r["limpia"]["f1_macro"] for r in seguros)
    aptos = [r for r in seguros if r["limpia"]["f1_macro"] >= tope - margen]
    return max(aptos, key=lambda r: (r["mezcla"]["cobertura_mezcla"], -AUMENTOS.index(r["aumento"])))["aumento"]


def exigir_mismo_aumento(guardado: dict | None, actual: dict, archivo: str) -> None:
    """Falla si `archivo` se genero con otro [aumento] de config.toml. Las
    epocas, metricas OOF y el aumento elegido salen de esas vistas: reusarlos
    con otro aumento no reproduce nada. Un archivo sin el campo (anterior al
    2026-11-30) tambien falla: no hay forma de saber con que se genero."""
    if guardado is None:
        raise ValueError(
            f"{archivo} no guarda con que [aumento] se genero (es anterior al 2026-11-30): "
            f"no hay aumento que restaurar. Repite buscar (y robustez) con el config.toml actual.")
    if guardado != actual:
        raise ValueError(
            f"{archivo} se genero con [aumento] = {guardado} y config.toml tiene {actual}. "
            f"Repite buscar (y robustez) o restaura ese [aumento] en config.toml.")


def _vistas(aumento: str, b: dict) -> int:
    return 0 if aumento == "ninguno" else max(b["vistas"])


def _leer(ruta: Path, manifiesto: dict, cfg: dict) -> dict:
    datos_json = json.loads(ruta.read_text())
    if datos_json["particion_huella"] != manifiesto["huella"]:
        raise ValueError(f"{ruta.name} es de otra particion")
    exigir_mismo_aumento(datos_json.get("aumento"), cfg["aumento"], ruta.name)
    return datos_json


def cabeza_elegida(salida: Path, manifiesto: dict, cfg: dict) -> tuple[dict, dict | None]:
    """(corrida, veredicto) que llevan robustez y final. Con parrilla.json, la
    variante adoptada por la regla D3 y su veredicto; si la parrilla no adopto
    ninguna, falla: 0.1.0 sigue siendo la referencia y no hay modelo nuevo que
    hacer. Sin parrilla.json, la ganadora de buscar (veredicto None)."""
    if (salida / "parrilla.json").exists():
        par = _leer(salida / "parrilla.json", manifiesto, cfg)
        cid = par["veredicto"]["adoptada"] if par.get("veredicto") else None
        if cid is None:
            raise ValueError("parrilla.json no adopta ninguna variante (o no termino): 0.1.0 sigue siendo la "
                             "referencia; no hay cabeza que llevar a robustez ni a final")
        fila = next(f for f in par["filas"] if f["fase"] == "cribado" and f["config_id"] == cid)
        return {**fila, **par["fijos"], "etapa": "parrilla", "arquitectura": par["arquitectura"]}, par["veredicto"]
    busqueda = _leer(salida / "busqueda.json", manifiesto, cfg)
    return ganadora(busqueda["corridas"], cfg["busqueda_clinica"]["margen_fine_tuning"]), None


def robustez(cfg: dict, manifiesto: dict, raiz: Path, salida: Path) -> dict:
    """Compara aumentos para la cabeza elegida (cabeza_elegida) midiendo, en
    CV, la vista limpia y las copias degradadas de train+val. `final` usa el
    elegido. Si la cabeza es la adoptada por la parrilla, aplica ademas el paso
    4 de la regla D3 (veredicto_con_robustez) y lo guarda en robustez.json.

    Cada aumento se repite con `repeticiones_aumento` sorteos de vistas y se
    elige por la media: el 2026-11-17 dos sorteos de las mismas 8 vistas de
    degradacion dieron F1 OOF limpia 0,680 y 0,635, mas que la diferencia que
    se queria medir."""
    b, clases, semilla = cfg["busqueda_clinica"], manifiesto["clases"], cfg["semilla"]
    g, ver = cabeza_elegida(salida, manifiesto, cfg)
    if g["etapa"] == "3-fine-tuning":
        raise ValueError("robustez compara aumentos sobre base congelada; la ganadora usa fine-tuning")
    arq, p = g["arquitectura"], {k: v for k, v in _params(g).items() if k != "vistas"}
    pool, _ = _grupos(manifiesto)
    y = np.array([clases.index(i["clase"]) for i in pool])
    folds = datos.pliegues(pool, clases, b["pliegues"], semilla)
    x = _imagenes(raiz, pool, cfg["imagen"]["lado"])
    emb_deg, brillo = conjuntos_degradados(arq, x, cfg)
    brillo["limpia"] = np.array([dg.brillo(im) for im in x])
    resultados = []
    for aumento in AUMENTOS:
        t0, pa, reps = time.perf_counter(), {**p, "vistas": _vistas(aumento, b)}, []
        # Sin aumento no hay sorteo: una sola corrida.
        for rep in range(1 if aumento == "ninguno" else b["repeticiones_aumento"]):
            emb = embeddings(arq, x, pa["vistas"], cfg, aumento, rep)
            r, _ = cv_cabeza(emb, y, folds, pa, cfg, clases)
            probs = oof_conjuntos(emb, emb_deg, y, folds, pa, cfg, r["epocas"])
            reps.append({"limpia": r, "mezcla": metricas.calibrar_mezcla(
                probs, brillo, y, clases, cfg["umbral"]["precision_objetivo"], b["brillo_minimo"])})
            print(f"[robustez] {aumento} #{rep}: F1 limpia {r['f1_macro']:.3f}, cobertura mezcla "
                  f"{reps[-1]['mezcla']['cobertura_mezcla']:.3f}", flush=True)
        resultados.append({
            "aumento": aumento,
            "limpia": {"f1_macro": statistics.mean(r["limpia"]["f1_macro"] for r in reps)},
            "mezcla": {"cobertura_mezcla": statistics.mean(r["mezcla"]["cobertura_mezcla"] for r in reps)},
            "peor_precision": _peor_precision(reps),
            "repeticiones": reps, "segundos": round(time.perf_counter() - t0, 1)})
    informe = {"particion_huella": manifiesto["huella"], "aumento_cfg": cfg["aumento"], "arquitectura": arq, "cabeza": p,
               "niveles": dg.NIVELES, "elegido": elegir_aumento(resultados, b["margen_aumento"], b["precision_minima_por_conjunto"]),
               "resultados": resultados}
    if ver is not None:
        informe["veredicto_parrilla"] = veredicto_con_robustez(ver, informe, b["precision_minima_por_conjunto"])
    (salida / "robustez.json").write_text(json.dumps(informe, indent=2, ensure_ascii=False))
    _robustez_md(salida, informe)
    return informe


def _peor_precision(reps: list[dict]) -> float:
    """Minimo, entre conjuntos, de la precision media de las aceptadas en los
    sorteos. Un conjunto sin aceptadas no cuenta: no afirma nada."""
    por_conjunto = {}
    for rep in reps:
        for k, c in rep["mezcla"]["por_conjunto"].items():
            if c["precision_aceptadas"] is not None:
                por_conjunto.setdefault(k, []).append(c["precision_aceptadas"])
    return min(statistics.mean(v) for v in por_conjunto.values())


def _robustez_md(salida: Path, informe: dict) -> None:
    filas = ["| aumento | conjunto | F1 macro OOF | cobertura | precision aceptadas |", "|---|---|---|---|---|"]
    for r in informe["resultados"]:
        for k in r["repeticiones"][0]["mezcla"]["por_conjunto"]:
            c = [rep["mezcla"]["por_conjunto"][k] for rep in r["repeticiones"]]
            precs = [v["precision_aceptadas"] for v in c if v["precision_aceptadas"] is not None]
            prec = f"{statistics.mean(precs):.3f}" if precs else "-"
            filas.append(f"| {r['aumento']} | {k} | {statistics.mean(v['f1_macro'] for v in c):.3f} | "
                         f"{statistics.mean(v['cobertura'] for v in c):.3f} | {prec} |")
    (salida / "robustez.md").write_text(
        "# Robustez de estado_clinico (CV 5 pliegues por serie; umbral calibrado sobre la mezcla; "
        "media de los sorteos de vistas)\n\n"
        f"Elegido: **{informe['elegido']}**\n\n" + "\n".join(filas) + "\n")


# --- parrilla de cabezales ------------------------------------------------------
# openspec/changes/mejora-cabezal-cnn. Compara cabezas con capas ocultas contra
# la de 0.1.0, con su base, su particion y sus hiperparametros, y decide con la
# regla D3 escrita antes de correr. Nunca lee test: ni las imagenes ni sus
# etiquetas entran en ninguna funcion de esta seccion.

# Base y valores de 0.1.0 (services/api/models/estado_clinico/metadatos.json,
# "hiperparametros"). lr, suavizado y pesos se fijan aqui y no con el primer
# valor de cada lista de config.toml: el primero de suavizado es 0.0, y con el
# el baseline no reproduciria 0.1.0.
ARQ_PARRILLA = "MobileNetV3Small"
FIJOS_0_1_0 = {"lr": 1e-3, "suavizado": 0.1, "pesos_clase": True}
BASELINE = {"capas_ocultas": 0, "unidades": None, "activacion": None, "dropout": 0.5, "vistas": 0,
            "early_stopping": True}
# Lo que la fila baseline del cribado debe reproducir sobre la particion de
# 0.1.0 (F1 y log loss OOF de metadatos.json, a 5 decimales; 38 epocas). Si
# no, nada de la parrilla es comparable con 0.1.0 y se para antes de gastar
# horas (tasks.md, U.2).
HUELLA_0_1_0 = "b91057db687099cc15202019f93384f2bcbe1fefaad7a508968b2e7ee6f53f25"
REFERENCIA_0_1_0 = {"f1_macro": 0.66513, "log_loss": 1.05775, "epocas": 38}
# Las candidatas de la confirmacion (D1).
N_CONFIRMACION = 3


def config_id(p: dict) -> str:
    """Estable e igual en las dos fases: solo depende de los hiperparametros."""
    forma = f"-u{p['unidades']}-{p['activacion']}" if p["capas_ocultas"] else ""
    return f"c{p['capas_ocultas']}{forma}-d{p['dropout']}-v{p['vistas']}-es{int(p['early_stopping'])}"


def configuraciones(b: dict) -> list[dict]:
    """Cribado, con el baseline primero. Con 0 capas, unidades y activacion
    no se cruzan: serian la misma red con otro nombre. early_stopping va en el
    bucle interno: sus dos valores leen la misma curva (_correr_parrilla)."""
    salida = []
    for c in b["capas_ocultas"]:
        formas = [(None, None)] if c == 0 else list(product(b["unidades"], b["activacion"]))
        for (u, a), d, v, es in product(formas, b["dropout"], b["vistas"], b["early_stopping"]):
            salida.append({"capas_ocultas": c, "unidades": u, "activacion": a, "dropout": d, "vistas": v,
                           "early_stopping": es})
    # Sin el baseline no hay contra que comparar, aunque config.toml lo deje fuera.
    return [BASELINE] + [p for p in salida if p != BASELINE]


# Centro preferido de los ejes de forma en el cribado por ejes: 1 capa de 128
# relu, el centro de docs/experimentos-cabeza.md. Si config.toml no incluye
# alguno de esos valores, se usa el primero de su lista (oculta_centro).
OCULTA_CENTRO = {"capas_ocultas": 1, "unidades": 128, "activacion": "relu"}


def oculta_centro(b: dict) -> dict | None:
    """OCULTA_CENTRO dentro del dominio de [busqueda_clinica]; None si la
    parrilla no tiene capas ocultas (no hay ejes de forma que mover)."""
    capas = [c for c in b["capas_ocultas"] if c]
    if not capas:
        return None
    return {k: v if v in b[k] else (capas if k == "capas_ocultas" else b[k])[0] for k, v in OCULTA_CENTRO.items()}


def configuraciones_por_eje(b: dict) -> list[dict]:
    """Cribado reducido (pedido del usuario el 2026-11-30 para que quepa en una
    sesion en CPU). SE DESVIA DE D1 (design.md de mejora-cabezal-cnn), que
    cribaba la parrilla completa: no explora interacciones entre ejes, y una
    combinacion que solo gana junta no aparece. Desde el baseline de 0.1.0 se
    mueve un eje a la vez (dropout, vistas, early_stopping, capas_ocultas);
    unidades y activacion se mueven desde oculta_centro, con el resto en el
    baseline. Todo valor sale de las listas de config.toml, salvo el baseline,
    que se incluye siempre (igual que en `configuraciones`, la completa, con
    --cribado completo)."""
    salida = [BASELINE]
    salida += [{**BASELINE, "dropout": d} for d in b["dropout"]]
    salida += [{**BASELINE, "vistas": v} for v in b["vistas"]]
    salida += [{**BASELINE, "early_stopping": es} for es in b["early_stopping"]]
    centro = oculta_centro(b)
    if centro:
        oculta = {**BASELINE, **centro}
        salida += [{**oculta, "capas_ocultas": c} for c in b["capas_ocultas"] if c]
        salida += [{**oculta, "unidades": u} for u in b["unidades"]]
        salida += [{**oculta, "activacion": a} for a in b["activacion"]]
    unicas = []
    for p in salida:
        if p not in unicas:
            unicas.append(p)
    return unicas


def _correr_parrilla(fase: str, configs: list[dict], emb, y, folds, cfg: dict, clases: list[str], repeticion: int,
                     contexto: dict, informe: dict, guardar) -> None:
    """Una fila por configuracion con la semilla de cfg. Las dos lecturas de
    early_stopping de una misma cabeza salen de la misma curva OOF (la de
    True es la epoca de menor log loss media; la de False, la ultima), asi que
    se entrena una vez y las dos filas informan los mismos segundos.

    En serie a proposito: el 2026-11-30, en un equipo de 8 nucleos y 8 GB,
    6 procesos dieron 1,5x (12 curvas en 191 s frente a ~280 s) y 4 procesos
    agotaron la memoria (cada uno carga TF y la base). Con hilos limitados por
    proceso, ademas, la log loss cambiaba en el octavo decimal."""
    grupos: dict[str, list[dict]] = {}
    for p in configs:
        grupos.setdefault(config_id({**p, "early_stopping": True}), []).append(p)
    for ps in grupos.values():
        pc = {**FIJOS_0_1_0, **ps[0]}
        t0 = time.perf_counter()
        _, curvas = cv_cabeza(emb, y, folds, pc, cfg, clases)
        segundos = time.perf_counter() - t0
        for p in ps:
            r = _resumen_cv(curvas, y, clases, p["early_stopping"])
            fila = {"fase": fase, "config_id": config_id(p), "es_baseline": p == BASELINE, **p,
                    "semilla": cfg["semilla"], "repeticion": repeticion,
                    "parametros": contexto["parametros_base"] + _cabeza(emb.shape[-1], len(clases), pc).count_params(),
                    **r, "segundos": round(segundos, 1), "particion_huella": contexto["huella"]}
            informe["filas"].append(fila)
            guardar()
            print(f"[{fase} {cfg['semilla']}] {fila['config_id']} -> F1 {r['f1_macro']:.4f} ll {r['log_loss']:.4f} "
                  f"ep {r['epocas']}", flush=True)
            if fase == "cribado" and fila["es_baseline"] and contexto["huella"] == HUELLA_0_1_0:
                obtenido = {"f1_macro": round(r["f1_macro"], 5), "log_loss": round(r["log_loss"], 5), "epocas": r["epocas"]}
                if obtenido != REFERENCIA_0_1_0:
                    raise RuntimeError(f"el baseline no reproduce 0.1.0: {obtenido} != {REFERENCIA_0_1_0}. "
                                       f"Nada de la parrilla seria comparable; revisa el entorno antes de seguir")


def _coma(x: float, formato: str) -> str:
    return format(x, formato).replace(".", ",")


def _delta(d: float, margen: float) -> str:
    """3 decimales, o los que hagan falta para que el texto no diga que una
    delta rechazada llega al margen (0,0096 se leeria «+0,010 < 0,01»)."""
    decimales = 3
    while round(d, decimales) >= margen - 1e-12 and decimales < 12:
        decimales += 1
    return _coma(d, f"+.{decimales}f")


def veredicto(filas: list[dict], revision: list[str], margen: float, semillas: list[int]) -> dict:
    """Regla D3, pasos 1 a 3, sobre las filas de confirmacion (design.md de
    mejora-cabezal-cnn). Una candidata se adopta si supera al baseline por >=
    `margen` de F1 OOF en cada semilla (comparacion pareada: mismos pliegues)
    y la media de recall de ninguna clase de `revision` baja (Q3 = a,
    estricta). Entre las que cumplen, mayor F1 medio; empate, menos parametros.
    El paso 4 (robustez) es veredicto_con_robustez.

    La tolerancia de 1e-9 es solo redondeo de coma flotante: 0,61 - 0,60 da
    0,00999...; no afloja la regla."""
    conf = [f for f in filas if f["fase"] == "confirmacion"]
    base = {f["semilla"]: f for f in conf if f["es_baseline"]}
    recall_base = {c: statistics.mean(base[s]["recall_por_clase"][c] for s in semillas) for c in revision}
    candidatas = {}
    for cid in dict.fromkeys(f["config_id"] for f in conf if not f["es_baseline"]):
        por_semilla = {f["semilla"]: f for f in conf if f["config_id"] == cid}
        deltas = {s: por_semilla[s]["f1_macro"] - base[s]["f1_macro"] for s in semillas}
        motivos = [f"semilla {s}: {_delta(d, margen)} < {_coma(margen, 'g')}"
                   for s, d in deltas.items() if d < margen - 1e-9]
        for c in revision:
            r = statistics.mean(por_semilla[s]["recall_por_clase"][c] for s in semillas)
            if r < recall_base[c] - 1e-9:
                motivos.append(f"recall medio de {c} baja de {_coma(recall_base[c], '.3f')} a {_coma(r, '.3f')}")
        candidatas[cid] = {"f1_medio": statistics.mean(por_semilla[s]["f1_macro"] for s in semillas),
                           "parametros": por_semilla[semillas[0]]["parametros"],
                           "deltas_f1": {str(s): d for s, d in deltas.items()}, "motivos": motivos}
    aptas = [cid for cid, c in candidatas.items() if not c["motivos"]]
    adoptada = min(aptas, key=lambda cid: (-candidatas[cid]["f1_medio"], candidatas[cid]["parametros"]), default=None)
    return {"adoptada": adoptada, "texto": f"se adopta {adoptada}" if adoptada else "ninguna supera a 0.1.0",
            "f1_medio_baseline": statistics.mean(base[s]["f1_macro"] for s in semillas),
            "recall_medio_baseline": recall_base, "candidatas": candidatas}


def veredicto_con_robustez(ver: dict, rob: dict, precision_minima: float) -> dict:
    """Regla D3, paso 4: la adoptada solo se mantiene si el aumento que
    robustez elige para ella no baja de `precision_minima` en ninguna
    degradacion. Si baja, no se prueba la segunda: un cabezal que afirma con
    mas error en fotos malas deshace la ronda 2 de la FICHA."""
    if ver["adoptada"] is None:
        return ver
    peor = next(r for r in rob["resultados"] if r["aumento"] == rob["elegido"])["peor_precision"]
    if peor >= precision_minima:
        return {**ver, "robustez": f"{rob['elegido']}: peor_precision {_coma(peor, '.3f')} >= {_coma(precision_minima, 'g')}"}
    return {**ver, "adoptada": None, "texto": "ninguna supera a 0.1.0",
            "robustez": f"{ver['adoptada']} descartada: robustez elige {rob['elegido']} con peor_precision "
                        f"{_coma(peor, '.3f')} < {_coma(precision_minima, 'g')}"}


def parrilla(cfg: dict, manifiesto: dict, raiz: Path, salida: Path, cribado: str = "ejes") -> dict:
    """Cribado con la semilla de 0.1.0 y sus pliegues (`cribado`: "ejes" =
    configuraciones_por_eje, 15 configuraciones, ~6 min en CPU; "completo" =
    configuraciones, 656, ~2,1 h medidas a ~23 s por curva) y
    confirmacion (las N_CONFIRMACION mejores del cribado sin contar el
    baseline, mas el baseline, con cada semilla de semillas_confirmacion), y
    el veredicto D3. Escribe parrilla.json y parrilla.md tras cada fila.

    La semilla de cada fase cambia inicializacion, orden de lotes, sorteo de
    vistas y pliegues; nunca la particion, que viene del manifiesto (hecho con
    cfg["semilla"]) y es la misma para todas las filas."""
    b, clases, semilla = cfg["busqueda_clinica"], manifiesto["clases"], cfg["semilla"]
    pool, _ = _grupos(manifiesto)
    y = np.array([clases.index(i["clase"]) for i in pool])
    x = _imagenes(raiz, pool, cfg["imagen"]["lado"])
    configs = configuraciones(b) if cribado == "completo" else configuraciones_por_eje(b)
    curvas = len({config_id({**p, "early_stopping": True}) for p in configs})
    print(f"cribado: {len(configs)} configuraciones, {len(configs) * b['pliegues']} entrenamientos de cabezal "
          f"(se corren {curvas * b['pliegues']}: early_stopping solo cambia la epoca que se lee de la misma curva)",
          flush=True)
    contexto = {"huella": manifiesto["huella"], "parametros_base": _base(ARQ_PARRILLA, cfg["imagen"]["lado"]).count_params()}
    informe = {"fecha": datetime.date.today().isoformat(), "particion_huella": manifiesto["huella"],
               "aumento": cfg["aumento"], "arquitectura": ARQ_PARRILLA, "fijos": FIJOS_0_1_0,
               "cribado": cribado, "semilla_cribado": semilla, "semillas_confirmacion": b["semillas_confirmacion"],
               "margen_cabezal": b["margen_cabezal"], "activaciones": b["activacion"],
               "filas": [], "veredicto": None}

    def guardar():
        _guardar_parrilla(salida, informe)

    def fase(nombre, lista, cfg_s, repeticion):
        emb = embeddings(ARQ_PARRILLA, x, max(b["vistas"]), cfg_s)
        folds = datos.pliegues(pool, clases, b["pliegues"], cfg_s["semilla"])
        _correr_parrilla(nombre, lista, emb, y, folds, cfg_s, clases, repeticion, contexto, informe, guardar)

    fase("cribado", configs, cfg, 0)
    candidatas = _top([f for f in informe["filas"] if not f["es_baseline"]], None, N_CONFIRMACION)
    confirmar = [{k: f[k] for k in BASELINE} for f in candidatas] + [BASELINE]
    print(f"confirmacion: {len(confirmar)} configuraciones x {len(b['semillas_confirmacion'])} semillas", flush=True)
    for rep, s in enumerate(b["semillas_confirmacion"]):
        fase("confirmacion", confirmar, {**cfg, "semilla": s}, rep)
    informe["veredicto"] = veredicto(informe["filas"], cfg["tareas"][TAREA_CLINICA]["revision_profesional"],
                                     b["margen_cabezal"], b["semillas_confirmacion"])
    guardar()
    return informe


def _guardar_parrilla(salida: Path, informe: dict) -> None:
    salida.mkdir(parents=True, exist_ok=True)
    (salida / "parrilla.json").write_text(json.dumps(informe, indent=2, ensure_ascii=False))
    clases = list(informe["filas"][0]["recall_por_clase"]) if informe["filas"] else []
    cols = ["fase", "config_id", "es_baseline", "capas_ocultas", "unidades", "activacion", "dropout",
            "early_stopping", "vistas", "semilla", "repeticion", "parametros", "epocas", "accuracy",
            "precision_macro", "recall_macro", "f1_macro", "log_loss"]
    filas = ["| " + " | ".join(cols + [f"recall {c}" for c in clases]) + " | segundos |",
             "|" + "---|" * (len(cols) + len(clases) + 1)]
    for f in informe["filas"]:
        celdas = ["-" if f[k] is None else f"{f[k]:.4f}" if isinstance(f[k], float) and k != "dropout" else str(f[k])
                  for k in cols]
        filas.append("| " + " | ".join(celdas + [f"{f['recall_por_clase'][c]:.3f}" for c in clases])
                     + f" | {f['segundos']} |")
    v = informe["veredicto"]
    if v is None:
        cierre = "Veredicto: pendiente (la parrilla no termino)."
    else:
        motivos = [f"- {cid}: " + ("cumple" if not c["motivos"] else "; ".join(c["motivos"]))
                   for cid, c in v["candidatas"].items()]
        cierre = f"Veredicto (regla D3, sin test): **{v['texto']}**\n\n" + "\n".join(motivos)
    (salida / "parrilla.md").write_text(
        "# Parrilla de cabezales de estado_clinico (CV 5 pliegues por serie sobre train+val, metricas OOF)\n\n"
        f"Particion `{informe['particion_huella']}` · base {informe['arquitectura']} · fijos {informe['fijos']} · "
        f"[aumento] {informe['aumento']} · {informe['fecha']}. Sin metricas de test.\n\n"
        + "\n".join(filas) + "\n\n" + cierre + "\n")


def _guardar(salida: Path, manifiesto: dict, aumento: dict, corridas: list[dict]) -> None:
    salida.mkdir(parents=True, exist_ok=True)
    (salida / "busqueda.json").write_text(json.dumps(
        {"particion_huella": manifiesto["huella"], "aumento": aumento, "corridas": corridas},
        indent=2, ensure_ascii=False))
    cols = ["etapa", "arquitectura", "vistas", "lr", "dropout", "suavizado", "pesos_clase", "ft_capas", "ft_lr",
            "epocas", "log_loss", "accuracy", "precision_macro", "recall_macro", "f1_macro", "segundos"]
    filas = ["| # | " + " | ".join(cols) + " |", "|" + "---|" * (len(cols) + 1)]
    for i, c in enumerate(corridas, 1):
        filas.append(f"| {i} | " + " | ".join(
            f"{c[k]:.3f}" if isinstance(c.get(k), float) and k not in ("lr", "ft_lr") else str(c.get(k, "-"))
            for k in cols) + " |")
    (salida / "busqueda.md").write_text(
        "# Busqueda de hiperparametros de estado_clinico (CV 5 pliegues por serie, metricas OOF)\n\n"
        + "\n".join(filas) + "\n")


# --- final ---------------------------------------------------------------------

def _tflite(m: keras.Model, variante: str, carpeta: Path) -> bytes:
    """SavedModel -> TFLite. Entrada y salida siguen en float32 en las tres
    variantes (clinico.py rechaza otra cosa); solo cambian los pesos."""
    sm = carpeta / f"savedmodel_{variante}"
    m.export(sm, format="tf_saved_model", verbose=False)
    conv = tf.lite.TFLiteConverter.from_saved_model(str(sm))
    if variante != "float32":
        conv.optimizations = [tf.lite.Optimize.DEFAULT]
    if variante == "float16":
        conv.target_spec.supported_types = [tf.float16]
    return conv.convert()


def _interprete(contenido: bytes):
    from ai_edge_litert.interpreter import Interpreter

    it = Interpreter(model_content=contenido)
    it.allocate_tensors()
    ent, sal = it.get_input_details()[0], it.get_output_details()[0]

    def predecir(x: np.ndarray) -> np.ndarray:
        salida = []
        for img in x.astype(np.float32):
            it.set_tensor(ent["index"], img[None])
            it.invoke()
            salida.append(it.get_tensor(sal["index"])[0].copy())
        return np.stack(salida)

    return predecir


def _latencia_ms(predecir, lado: int) -> float:
    x = np.zeros((1, lado, lado, 3), np.float32)
    for _ in range(5):
        predecir(x)
    tiempos = []
    for _ in range(50):
        t0 = time.perf_counter()
        predecir(x)
        tiempos.append(time.perf_counter() - t0)
    return statistics.median(tiempos) * 1000


def _elegir_variante(fidelidad: dict, tolerancia: float, max_dif: float) -> str:
    """La mas chica que, sobre las fotos de train+val, no baja la F1 macro mas
    de `tolerancia` respecto de Keras, coincide en argmax en >= 99 % y no mueve
    ninguna probabilidad mas de `max_dif`. Se decide sin test.

    El tope de probabilidad es necesario: decidir() compara la confianza con
    umbrales, y sobre fotos de entrenamiento (donde el modelo esta confiado)
    el argmax casi nunca cambia aunque la cuantizacion deforme la salida. El
    2026-11-17 int8 paso los dos primeros criterios con max|dif| 0.685 y en
    test cayo de F1 0.678 a 0.599."""
    for v in VARIANTES:
        f = fidelidad[v]
        if f["delta_f1"] <= tolerancia and f["coincidencia_argmax"] >= 0.99 and f["max_abs_dif"] <= max_dif:
            return v
    return "float32"


def final(cfg: dict, manifiesto: dict, motivos: dict, raiz: Path, salida: Path) -> dict:
    if (salida / "exportado").exists():
        raise ValueError(f"{salida / 'exportado'} ya existe: test se mide una sola vez por salida")
    b, clases, semilla, lado = cfg["busqueda_clinica"], manifiesto["clases"], cfg["semilla"], cfg["imagen"]["lado"]
    g, _ = cabeza_elegida(salida, manifiesto, cfg)
    p = _params(g)
    # metadatos.json debe decir que cabeza se exporto, tambien con 0 capas.
    g = {**g, **p}
    con_ft = g["etapa"] == "3-fine-tuning"
    arq = g["arquitectura"]
    epocas_cab = g.get("epocas_cabeza", g["epocas"])
    # Con robustez.json (subcomando robustez) el aumento y las epocas salen de
    # ahi y la calibracion usa la mezcla limpia + degradadas. Sin el, se usa
    # el aumento "geometrico" y se calibra solo sobre la vista limpia. Ninguno
    # de los dos caminos reproduce la corrida del 2026-11-17: las semillas de
    # los aumentos cambiaron el 2026-11-30.
    rob = json.loads((salida / "robustez.json").read_text()) if (salida / "robustez.json").exists() else None
    # Regla D3, paso 4: la adoptada por la parrilla solo se exporta si robustez
    # la confirmo (veredicto_con_robustez), y para esta misma variante.
    if g["etapa"] == "parrilla" and (rob or {}).get("veredicto_parrilla", {}).get("adoptada") != g["config_id"]:
        raise ValueError(f"{g['config_id']} es la adoptada por parrilla.json pero robustez.json no la confirma: "
                         f"corre robustez antes de final (regla D3, paso 4)")
    aumento = "geometrico"
    if rob:
        if rob["particion_huella"] != manifiesto["huella"] or rob["arquitectura"] != arq or con_ft:
            raise ValueError("robustez.json no corresponde a la ganadora de busqueda.json")
        exigir_mismo_aumento(rob.get("aumento_cfg"), cfg["aumento"], "robustez.json")
        # Misma arquitectura no basta: el aumento elegido y las epocas son de
        # la cabeza con que corrio robustez (QA 2026-11-30).
        if rob.get("cabeza") != {k: v for k, v in p.items() if k != "vistas"}:
            raise ValueError(f"robustez.json se corrio con la cabeza {rob.get('cabeza')} y la elegida es "
                             f"{ {k: v for k, v in p.items() if k != 'vistas'} }: repite robustez")
        aumento = rob["elegido"]
        p["vistas"] = _vistas(aumento, b)
        # El modelo final usa el sorteo 0 de vistas: sus epocas y metricas OOF
        # son las de ese sorteo, no las de la corrida de busqueda.json.
        sorteo0 = next(r for r in rob["resultados"] if r["aumento"] == aumento)["repeticiones"][0]["limpia"]
        epocas_cab = sorteo0["epocas"]
        g = {**{k: v for k, v in g.items() if k != "segundos"}, **sorteo0, "aumento": aumento, "vistas": p["vistas"]}

    pool, test = _grupos(manifiesto)
    y = np.array([clases.index(i["clase"]) for i in pool])
    folds = datos.pliegues(pool, clases, b["pliegues"], semilla)
    x = _imagenes(raiz, pool, lado)
    emb = embeddings(arq, x, p["vistas"], cfg, aumento)

    # OOF de la configuracion ganadora: calibran temperatura y umbrales.
    if rob:
        emb_deg, brillo = conjuntos_degradados(arq, x, cfg)
        brillo["limpia"] = np.array([dg.brillo(im) for im in x])
        probs_oof = oof_conjuntos(emb, emb_deg, y, folds, p, cfg, epocas_cab)
        oof = probs_oof["limpia"]
    else:
        oof = np.zeros((len(y), len(clases)))
        for tr, ev in folds:
            if con_ft:
                cab, _ = entrenar_cabeza(emb, y, tr, [], p, cfg, epocas_cab)
                oof[ev] = entrenar_ft(arq, cab, x, y, tr, ev, {**p, **{k: g[k] for k in ("ft_capas", "ft_lr")}},
                                      cfg, g["epocas"])[1][-1]
            else:
                oof[ev] = entrenar_cabeza(emb, y, tr, ev, p, cfg, g["epocas"])[1][-1]

    # Modelo final: todo train+val, mismas epocas.
    todos = np.arange(len(y))
    cab, _ = entrenar_cabeza(emb, y, todos, [], p, cfg, epocas_cab)
    if con_ft:
        m, _ = entrenar_ft(arq, cab, x, y, todos, [], {**p, **{k: g[k] for k in ("ft_capas", "ft_lr")}}, cfg, g["epocas"])
    else:
        m, _ = _modelo_completo(arq, cab, cfg, p)
        # El modelo exportado debe ser la misma funcion que se valido en CV.
        dif = np.abs(m.predict(x.astype(np.float32), verbose=0) - cab.predict(emb[0], verbose=0)).max()
        if dif > 1e-4:
            raise RuntimeError(f"base + cabeza no reproduce la cabeza sobre embeddings (max|dif| {dif:.2e})")

    objetivo = cfg["umbral"]["precision_objetivo"]
    if rob:
        mezcla = metricas.calibrar_mezcla(probs_oof, brillo, y, clases, objetivo, b["brillo_minimo"])
        raw_val, y_val = metricas.mezcla_apta(probs_oof, brillo, y, b["brillo_minimo"])
        t = mezcla["temperatura"]
    else:
        raw_val, y_val, t = oof, y, metricas.ajustar_temperatura(oof, y)
    # softmax((Wx + b) / t) = softmax((W/t)x + b/t): la temperatura queda en los
    # pesos y el .tflite sigue siendo base + Dense softmax, sin capa nueva.
    kernel, sesgo = m.layers[-1].get_weights()
    m.layers[-1].set_weights([kernel / t, sesgo / t])
    oof_t, val_t = metricas.con_temperatura(oof, t), metricas.con_temperatura(raw_val, t)
    umbral = metricas.calibrar_umbral(val_t, y_val, objetivo)

    carpeta = salida / arq
    carpeta.mkdir(parents=True, exist_ok=True)
    m.save(carpeta / "modelo.keras")
    m.save_weights(carpeta / "pesos.weights.h5")
    p_pool = m.predict(x.astype(np.float32), verbose=0)
    f1_keras_pool = metricas.metricas(y, p_pool.argmax(1), clases)["f1_macro"]
    tflites, fidelidad = {}, {}
    for v in VARIANTES:
        tflites[v] = _tflite(m, v, carpeta)
        pv = _interprete(tflites[v])(x)
        fidelidad[v] = {
            "mb": len(tflites[v]) / 1e6,
            "max_abs_dif": float(np.abs(pv - p_pool).max()),
            "coincidencia_argmax": float((pv.argmax(1) == p_pool.argmax(1)).mean()),
            "delta_f1": f1_keras_pool - metricas.metricas(y, pv.argmax(1), clases)["f1_macro"],
            "latencia_ms": _latencia_ms(_interprete(tflites[v]), lado),
        }
    variante = _elegir_variante(fidelidad, b["tolerancia_cuantizacion"], b["max_dif_probabilidad"])

    # Todo lo que sale de train+val se calcula antes de abrir test.
    if rob:
        uss = metricas.calibrar_umbral_sin_senales(val_t, y_val, clases, umbral)
        extra_rob = {
            "aumento": aumento, "mezcla_oof": mezcla,
            "umbral_alguna_senal": metricas.calibrar_umbral_senal(val_t, y_val, clases, b["precision_alguna_senal"]),
            "clases_no_fiables": metricas.clases_no_fiables(oof_t, y, clases, umbral, uss, b["minimo_fotos_clase"],
                                                            objetivo),
        }

    # --- test: unica lectura -----------------------------------------------------
    y_test = np.array([clases.index(i["clase"]) for i in test])
    x_test = _imagenes(raiz, test, lado)
    p_keras = m.predict(x_test.astype(np.float32), verbose=0)
    p_test_lite = {v: _interprete(c)(x_test) for v, c in tflites.items()}
    # Todo lo que se informa como "test" sale del .tflite que se entrega.
    p_test = p_test_lite[variante]
    p_sin_t = metricas.con_temperatura(p_test, 1 / t)  # deshace t solo para informar el ECE previo
    pred = p_test.argmax(axis=1)
    resultado = {
        "arquitectura": arq, "configuracion": g, "temperatura": t,
        "parametros": m.count_params(),
        "test": metricas.metricas(y_test, pred, clases),
        "test_keras": metricas.metricas(y_test, p_keras.argmax(1), clases),
        "test_por_variante": {v: metricas.metricas(y_test, pp.argmax(1), clases) | {
            "max_abs_dif_vs_keras": float(np.abs(pp - p_keras).max())} for v, pp in p_test_lite.items()},
        "umbral": {"oof": metricas.evaluar_umbral(oof_t, y, umbral), "test": metricas.evaluar_umbral(p_test, y_test, umbral)},
        "clinico": metricas.evaluacion_clinica(val_t, y_val, p_test, y_test, clases, umbral,
                                               extra_rob["clases_no_fiables"] if rob else frozenset()),
        "calibracion": {"oof_sin_t": metricas.ece(oof, y)["ece"], "oof_con_t": metricas.ece(oof_t, y)["ece"],
                        "test_sin_t": metricas.ece(p_sin_t, y_test), "test_con_t": metricas.ece(p_test, y_test)},
        "accuracy_ic95": metricas.wilson(int((pred == y_test).sum()), len(y_test)),
        "oof": metricas.metricas(y, oof.argmax(1), clases),
        "fidelidad": fidelidad, "variante": variante,
    }
    if rob:
        resultado["robustez"] = extra_rob

    entorno = {"tensorflow": tf.__version__, "keras": keras.__version__, "numpy": np.__version__, "dispositivo": "CPU"}
    modelo._exportar(resultado, TAREA_CLINICA, cfg, manifiesto, salida, entorno)
    destino = salida / "exportado"
    (destino / "modelo.tflite").write_bytes(tflites[variante])
    meta = json.loads((destino / "metadatos.json").read_text())
    meta.update({
        "tflite": f"modelo.tflite ({variante})",
        "temperatura": t,
        "calibracion_umbrales": "predicciones OOF de CV 5 pliegues por serie sobre train+val",
        "hiperparametros": g,
        "rechazadas": motivos,
    })
    if rob:
        r = resultado["robustez"]
        meta.update({
            "calibracion_umbrales": ("predicciones OOF de CV 5 pliegues por serie sobre train+val: vista limpia y "
                                     f"{len(dg.NIVELES)} copias degradadas (degradaciones.NIVELES), sin las de brillo "
                                     f"< {b['brillo_minimo']}"),
            # Las lee clinico.cargar del servicio; sin ellas, el servicio no aplica esas reglas.
            "calidad_minima": {"brillo": b["brillo_minimo"], "lado_origen": lado_minimo(cfg, TAREA_CLINICA)},
            "umbral_alguna_senal": r["umbral_alguna_senal"],
            "clases_no_fiables": r["clases_no_fiables"],
        })
    (destino / "metadatos.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False))
    (salida / "final.json").write_text(json.dumps(
        {"fecha": datetime.date.today().isoformat(), **resultado}, indent=2, ensure_ascii=False))
    return resultado


def main() -> None:
    parser = argparse.ArgumentParser(prog="entrenamiento.busqueda_clinica")
    parser.add_argument("comando", choices=["buscar", "parrilla", "robustez", "final"])
    parser.add_argument("--dataset", type=Path, required=True, help="carpeta que contiene estado_clinico/<clase>/")
    parser.add_argument("--series", type=Path, required=True)
    parser.add_argument("--salida", type=Path, required=True, help="se escribe en <salida>/estado_clinico/")
    parser.add_argument("--config", type=Path, default=RUTA_POR_DEFECTO)
    parser.add_argument("--cribado", choices=["ejes", "completo"], default="ejes",
                        help="solo parrilla: un eje a la vez desde el baseline (ejes; por defecto, se desvia de D1 "
                             "de la spec, ~11 min) o la parrilla completa que pide D1 (completo, ~2,1 h)")
    args = parser.parse_args()
    exigir_fuera_del_repo(args.salida, "--salida")

    cfg = cargar_config(args.config)
    raiz, salida = args.dataset / TAREA_CLINICA, args.salida / TAREA_CLINICA
    manifiesto, motivos = _particionar(cfg, TAREA_CLINICA, raiz, salida, args.series)
    if args.comando == "buscar":
        buscar(cfg, manifiesto, raiz, salida)
    elif args.comando == "parrilla":
        print(f"veredicto: {parrilla(cfg, manifiesto, raiz, salida, args.cribado)['veredicto']['texto']}; tabla en {salida / 'parrilla.md'}")
    elif args.comando == "robustez":
        informe = robustez(cfg, manifiesto, raiz, salida)
        print(f"elegido: {informe['elegido']}; tabla en {salida / 'robustez.md'}")
        if "veredicto_parrilla" in informe:
            print(f"veredicto de la parrilla tras robustez: {informe['veredicto_parrilla']['texto']}")
    else:
        r = final(cfg, manifiesto, motivos, raiz, salida)
        t = r["test"]
        print(f"test: acc {t['accuracy']:.3f} P {t['precision_macro']:.3f} R {t['recall_macro']:.3f} "
              f"F1 {t['f1_macro']:.3f}; variante {r['variante']}; reporte en {salida / 'final.json'}")


if __name__ == "__main__":
    main()
