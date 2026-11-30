"""Experimentos de la cabeza de `estado_clinico` sobre la particion fija.

  python -m entrenamiento.experimentos_cabeza --dataset DIR --series CSV --salida DIR [--semillas 5]

Compara, desde la cabeza actual de config.toml ([entrenamiento]: Dropout +
Dense softmax, early stopping sobre val_loss), variantes de dropout, parada,
aumento, capas ocultas, unidades y activacion (modelo.cabeza). Barrido uno a
la vez desde el baseline (etapa 1) y despues las combinaciones de los mejores
valores de cada eje (etapa 2), elegidos solo con validacion.

Decisiones:
- Base congelada (la fase 1 de modelo.entrenar) con embeddings cacheados, como
  busqueda_clinica. El fine-tuning (fase 2) queda fuera: mide la base, no la
  cabeza, y multiplicaria el costo por ~50 en CPU.
- Aumento: la vista e del [aumento] de config.toml se precalcula y la epoca e
  la usa (una vista nueva por epoca, igual que el aumento en linea de
  modelo._datasets, que tambien sortea una vez por foto y epoca).
- Cada semilla k cambia la inicializacion, el dropout, el barajado y el sorteo
  de las vistas; la particion es siempre la misma. La semilla k es la misma
  para todas las variantes: las diferencias se comparan pareadas.
- Seleccion con val (55 fotos). Test (71) se informa por variante y no decide
  nada: ni la etapa 2 ni el veredicto lo leen.
"""

import argparse
import datetime
import json
import math
import statistics
import time
from pathlib import Path

import keras
import numpy as np
import tensorflow as tf

from . import datos, metricas, modelo
from .__main__ import _particionar
from .busqueda_clinica import SALTO_SEMILLA, _base, _imagenes, embeddings
from .config import RUTA_POR_DEFECTO, TAREA_CLINICA, cargar_config, exigir_fuera_del_repo

# La del modelo instalado de estado_clinico (FICHA de kaggle_nail, seccion 11).
ARQUITECTURA = "MobileNetV3Small"
# Tope de las variantes "largas": 3x fase1_epocas. Con 20 el early stopping
# del baseline puede cortar por tope y no por paciencia; 60 es el
# epocas_max_cabeza de busqueda_clinica.
EPOCAS_LARGAS = 60
# Veredicto fijado antes de correr: una variante supera al baseline si la
# media de las diferencias pareadas de F1 macro en val supera 0,02 y dos
# errores estandar de esas diferencias. 0,02 es el piso pedido (con pocas
# fotos, menos de 2 puntos es ruido) y no cubre el ruido de muestreo de las 55
# fotos de val, que se informa aparte (bootstrap del baseline).
MARGEN_F1 = 0.02
METRICAS = ("accuracy", "precision_macro", "recall_macro", "f1_macro")


def etapa1(ent: dict) -> dict[str, dict]:
    """Variantes uno a la vez. Cada una cambia un eje del baseline (el capas
    ocultas = 1 de referencia, 128 relu, es el centro de unidades y activacion)."""
    b = {"dropout": ent["dropout"], "capas_ocultas": ent["capas_ocultas"], "unidades": ent["unidades"],
         "activacion": ent["activacion"], "parada": True, "epocas": ent["fase1_epocas"], "aumento": True}
    oculta = {**b, "capas_ocultas": 1, "unidades": 128, "activacion": "relu"}
    v = {"baseline": b}
    for d in (0.3, 0.4, 0.5):
        v[f"dropout_{d}"] = {**b, "dropout": d}
    v["sin_parada_20"] = {**b, "parada": False}
    v[f"parada_{EPOCAS_LARGAS}"] = {**b, "epocas": EPOCAS_LARGAS}
    v[f"sin_parada_{EPOCAS_LARGAS}"] = {**b, "parada": False, "epocas": EPOCAS_LARGAS}
    v["sin_aumento"] = {**b, "aumento": False}
    v["1_capa_128_relu"] = oculta
    v["2_capas_128_relu"] = {**oculta, "capas_ocultas": 2}
    for u in (64, 256, 512):
        v[f"1_capa_{u}_relu"] = {**oculta, "unidades": u}
    for a in ("gelu", "swish", "elu", "tanh"):
        v[f"1_capa_128_{a}"] = {**oculta, "activacion": a}
    return v


# Eje -> variantes de etapa1 que compiten en el. "capas" decide 0/1/2; si gana
# 1 o 2, unidades y activacion salen de sus ejes (medidos con 1 capa).
EJES = {
    "dropout": ("baseline", "dropout_0.3", "dropout_0.4", "dropout_0.5"),
    "parada": ("baseline", "sin_parada_20", f"parada_{EPOCAS_LARGAS}", f"sin_parada_{EPOCAS_LARGAS}"),
    "aumento": ("baseline", "sin_aumento"),
    "capas": ("baseline", "1_capa_128_relu", "2_capas_128_relu"),
    "unidades": ("1_capa_64_relu", "1_capa_128_relu", "1_capa_256_relu", "1_capa_512_relu"),
    "activacion": ("1_capa_128_relu", "1_capa_128_gelu", "1_capa_128_swish", "1_capa_128_elu", "1_capa_128_tanh"),
}


def etapa2(variantes: dict[str, dict], resumen: dict[str, dict]) -> dict[str, dict]:
    """Dos combinaciones, por F1 macro media en val: la de los mejores valores
    de cada eje, y su gemela con o sin capa oculta (la que no sea), para que
    las dos familias de cabeza lleguen a la final con su mejor configuracion."""
    mejor = {e: variantes[max(vs, key=lambda n: resumen[n]["val"]["f1_macro"]["media"])] for e, vs in EJES.items()}
    combo = {"dropout": mejor["dropout"]["dropout"], "parada": mejor["parada"]["parada"],
             "epocas": mejor["parada"]["epocas"], "aumento": mejor["aumento"]["aumento"],
             "unidades": mejor["unidades"]["unidades"], "activacion": mejor["activacion"]["activacion"]}
    capas = mejor["capas"]["capas_ocultas"]
    otra = 0 if capas else max((1, 2), key=lambda c: resumen[EJES["capas"][c]]["val"]["f1_macro"]["media"])
    salida = {}
    sin_capa = {k: variantes["baseline"][k] for k in ("unidades", "activacion")}
    for c in (capas, otra):
        # Sin capa oculta, unidades y activacion no existen: se fijan a las del
        # baseline para que la comparacion con lo ya medido no las cuente.
        p = {**combo, "capas_ocultas": c, **(sin_capa if c == 0 else {})}
        if p not in variantes.values():  # ya medida en etapa 1
            salida[f"combo_{c}_capas"] = p
    return salida


def correr(p: dict, emb_train: np.ndarray, y: dict, emb: dict, ent: dict, clases: list[str], semilla: int) -> dict:
    """Una variante con una semilla. emb_train: (1 + vistas, n, d), vista 0
    limpia. Devuelve metricas de val y test y las epocas."""
    n_clases = len(clases)
    keras.backend.clear_session()
    modelo.fijar_determinismo(semilla)
    entrada = keras.Input((emb_train.shape[-1],))
    cab = keras.Model(entrada, modelo.cabeza(entrada, n_clases, p["dropout"], p["capas_ocultas"],
                                             p["unidades"], p["activacion"]))
    cab.compile(keras.optimizers.Adam(ent["fase1_lr"]), "sparse_categorical_crossentropy")
    pesos = datos.pesos_de_clase(list(y["train"]), n_clases)
    peso = np.array([pesos[int(k)] for k in y["train"]], np.float32)
    vistas = emb_train[1:] if p["aumento"] else emb_train[:1]
    rng = np.random.default_rng(semilla)
    # Un fit por epoca, con su vista y su barajado: un PyDataset no sirve,
    # porque Keras rehace (y precarga) el iterador antes de avisar el fin de
    # epoca, y la epoca siguiente podia leer la vista anterior.
    # La parada copia keras.callbacks.EarlyStopping(monitor="val_loss",
    # patience, restore_best_weights=True): mejora estricta, y al terminar
    # restaura la mejor epoca aunque no haya parado por paciencia.
    mejor, mejor_epoca, pesos_mejor, espera, corridas = np.inf, 0, None, 0, 0
    t0 = time.perf_counter()
    for e in range(p["epocas"]):
        orden = rng.permutation(len(peso))
        cab.fit(vistas[e % len(vistas)][orden], y["train"][orden], sample_weight=peso[orden],
                batch_size=ent["lote"], epochs=1, shuffle=False, verbose=0)
        corridas = e + 1
        if not p["parada"]:
            continue
        perdida = cab.evaluate(emb["val"], y["val"], verbose=0)
        espera += 1
        if perdida < mejor:
            mejor, mejor_epoca, pesos_mejor, espera = perdida, e, cab.get_weights(), 0
        if espera >= ent["paciencia"] and e > 0:
            break
    if p["parada"]:
        cab.set_weights(pesos_mejor)
    probs = {k: cab.predict(emb[k], verbose=0) for k in ("val", "test")}
    return {
        "semilla": semilla,
        "epocas_corridas": corridas,
        # Con parada, la epoca restaurada (la de menor val_loss).
        "epocas_efectivas": mejor_epoca + 1 if p["parada"] else corridas,
        "parametros_cabeza": cab.count_params(),
        "segundos": round(time.perf_counter() - t0, 2),
        "val_log_loss": float(keras.losses.sparse_categorical_crossentropy(y["val"], probs["val"]).numpy().mean()),
        **{k: metricas.metricas(y[k], probs[k].argmax(1), clases) for k in ("val", "test")},
    }


def _media_desv(valores: list[float]) -> dict:
    return {"media": statistics.mean(valores), "desv": statistics.stdev(valores) if len(valores) > 1 else 0.0}


def resumir(corridas: list[dict], revision: list[str]) -> dict:
    return {
        "epocas_efectivas": _media_desv([c["epocas_efectivas"] for c in corridas]),
        "segundos": _media_desv([c["segundos"] for c in corridas]),
        **{k: {**{m: _media_desv([c[k][m] for c in corridas]) for m in METRICAS},
               "recall_por_clase": {cl: statistics.mean(c[k]["por_clase"][cl]["recall"] for c in corridas)
                                    for cl in revision}}
           for k in ("val", "test")},
    }


def veredicto(f1_variante: list[float], f1_baseline: list[float]) -> dict:
    """Diferencias pareadas por semilla de F1 macro en val (ver MARGEN_F1)."""
    d = [a - b for a, b in zip(f1_variante, f1_baseline)]
    media = statistics.mean(d)
    ee = statistics.stdev(d) / math.sqrt(len(d)) if len(d) > 1 else float("inf")
    return {"delta_f1_val": media, "ee": ee, "supera": media > MARGEN_F1 and media > 2 * ee}


def bootstrap_f1(matriz: list[list[int]], clases: list[str], semilla: int, n: int = 2000) -> float:
    """Desviacion de la F1 macro al remuestrear las fotos de val: el ruido que
    las semillas no ven (la misma val para todas las variantes). Los pares
    (real, predicha) salen de la matriz de confusion: el orden no importa."""
    mc = np.array(matriz)
    k = np.arange(len(clases))
    y_true = np.repeat(k, mc.sum(1))
    y_pred = np.concatenate([np.repeat(k, fila) for fila in mc])
    rng = np.random.default_rng(semilla)
    f1 = [metricas.metricas(y_true[i], y_pred[i], clases)["f1_macro"]
          for i in (rng.integers(0, len(y_true), len(y_true)) for _ in range(n))]
    return statistics.stdev(f1)



def tabla_md(informe: dict) -> str:
    """Tabla comparativa (media +- desv. entre semillas) y recall por clase de
    revision_profesional (media entre semillas)."""
    def md(r, m):
        return f"{r[m]['media']:.3f} ± {r[m]['desv']:.3f}"

    cols = ("acc", "P macro", "R macro", "F1 macro")
    filas = ["| variante | etapa | parametros | epocas efectivas | "
             + " | ".join(f"val {c}" for c in cols) + " | " + " | ".join(f"test {c}" for c in cols)
             + " | Δ F1 val (ee) | supera |", "|" + "---|" * 15]
    for n, v in informe["variantes"].items():
        r, ve = v["resumen"], v["veredicto"]
        filas.append(f"| {n} | {v['etapa']} | {v['parametros']:,} | {r['epocas_efectivas']['media']:.1f} | "
                     + " | ".join(md(r["val"], m) for m in METRICAS) + " | "
                     + " | ".join(md(r["test"], m) for m in METRICAS)
                     + f" | {ve['delta_f1_val']:+.3f} ({ve['ee']:.3f}) | {'si' if ve['supera'] else 'no'} |")
    clases = list(next(iter(informe["variantes"].values()))["resumen"]["val"]["recall_por_clase"])
    recall = ["| variante | " + " | ".join(f"{c} (val/test)" for c in clases) + " |", "|" + "---|" * (len(clases) + 1)]
    for n, v in informe["variantes"].items():
        r = v["resumen"]
        recall.append(f"| {n} | " + " | ".join(
            f"{r['val']['recall_por_clase'][c]:.2f} / {r['test']['recall_por_clase'][c]:.2f}" for c in clases) + " |")
    return "\n".join(filas) + "\n\nRecall por clase de revision_profesional (media entre semillas):\n\n" + "\n".join(recall) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(prog="entrenamiento.experimentos_cabeza")
    parser.add_argument("--dataset", type=Path, required=True, help="carpeta que contiene estado_clinico/<clase>/")
    parser.add_argument("--series", type=Path, required=True)
    parser.add_argument("--salida", type=Path, required=True, help="se escribe en <salida>/estado_clinico/")
    parser.add_argument("--semillas", type=int, default=5)
    parser.add_argument("--config", type=Path, default=RUTA_POR_DEFECTO)
    args = parser.parse_args()
    exigir_fuera_del_repo(args.salida, "--salida")

    cfg = cargar_config(args.config)
    ent, semilla0 = cfg["entrenamiento"], cfg["semilla"]
    raiz, salida = args.dataset / TAREA_CLINICA, args.salida / TAREA_CLINICA
    manifiesto, _ = _particionar(cfg, TAREA_CLINICA, raiz, salida, args.series)
    clases = manifiesto["clases"]
    revision = cfg["tareas"][TAREA_CLINICA]["revision_profesional"]
    items = {k: [a for a in manifiesto["archivos"] if a["particion"] == k] for k in datos.PARTICIONES}
    y = {k: np.array([clases.index(a["clase"]) for a in v]) for k, v in items.items()}
    x = {k: _imagenes(raiz, v, cfg["imagen"]["lado"]) for k, v in items.items()}

    t0 = time.perf_counter()
    emb = {k: embeddings(ARQUITECTURA, x[k], 0, cfg)[0] for k in ("val", "test")}
    semillas = [semilla0 + SALTO_SEMILLA * k for k in range(args.semillas)]
    # Vista 0 limpia + EPOCAS_LARGAS vistas aumentadas, un sorteo por semilla.
    emb_train = [embeddings(ARQUITECTURA, x["train"], EPOCAS_LARGAS, cfg, "geometrico", k) for k in range(args.semillas)]
    t_emb = time.perf_counter() - t0
    print(f"embeddings: {t_emb:.0f} s", flush=True)
    params_base = _base(ARQUITECTURA, cfg["imagen"]["lado"]).count_params()

    variantes, crudo = {}, {}

    def medir(nombre, p, etapa):
        variantes[nombre] = p
        corr = [correr(p, emb_train[k], y, emb, ent, clases, s) for k, s in enumerate(semillas)]
        crudo[nombre] = {"etapa": etapa, "params": p, "parametros": params_base + corr[0]["parametros_cabeza"],
                         "corridas": corr, "resumen": resumir(corr, revision)}
        r = crudo[nombre]["resumen"]
        print(f"[{etapa}] {nombre}: F1 val {r['val']['f1_macro']['media']:.3f}+-{r['val']['f1_macro']['desv']:.3f} "
              f"ep {r['epocas_efectivas']['media']:.1f} ({r['segundos']['media']:.1f} s/corrida)", flush=True)

    for nombre, p in etapa1(ent).items():
        medir(nombre, p, 1)
    # La etapa 2 solo mira val.
    for nombre, p in etapa2(variantes, {n: c["resumen"] for n, c in crudo.items()}).items():
        medir(nombre, p, 2)

    f1_base = [c["val"]["f1_macro"] for c in crudo["baseline"]["corridas"]]
    for c in crudo.values():
        c["veredicto"] = veredicto([r["val"]["f1_macro"] for r in c["corridas"]], f1_base)
    # Reentrena la primera semilla del baseline: debe salir identica (y da la
    # matriz de val para el bootstrap).
    base0 = correr(variantes["baseline"], emb_train[0], y, emb, ent, clases, semillas[0])
    if any(base0[k] != crudo["baseline"]["corridas"][0][k] for k in ("val", "test", "epocas_efectivas")):
        raise RuntimeError("la misma semilla no reprodujo el baseline: el entrenamiento no es determinista")
    informe = {
        "fecha": datetime.date.today().isoformat(),
        "arquitectura": ARQUITECTURA, "parametros_base": params_base,
        "particion": {k: manifiesto[k] for k in ("huella", "semilla", "conteos")},
        "semillas": semillas, "aumento_cfg": cfg["aumento"],
        "entrenamiento": {k: ent[k] for k in ("lote", "fase1_lr", "fase1_epocas", "paciencia")},
        "margen_f1": MARGEN_F1, "segundos_embeddings": round(t_emb, 1),
        "desv_bootstrap_f1_val_baseline": bootstrap_f1(base0["val"]["matriz_confusion"], clases, semilla0),
        "reproducible": True,
        "entorno": {"tensorflow": tf.__version__, "keras": keras.__version__, "numpy": np.__version__},
        "variantes": crudo,
    }
    (salida / "experimentos_cabeza.json").write_text(json.dumps(informe, indent=2, ensure_ascii=False))
    (salida / "experimentos_cabeza.md").write_text(tabla_md(informe))
    print(f"listo: {salida / 'experimentos_cabeza.json'} y .md")


if __name__ == "__main__":
    main()
