"""Busqueda rapida de hiperparametros y normalizacion para la forma de unas.

  python -m entrenamiento.busqueda_forma --dataset DIR --salida DIR [--semillas 3]

Por que es rapida: la base (MobileNetV3Small / EfficientNetB0) se congela y sus
embeddings se calculan UNA vez por (arquitectura, normalizacion). Despues cada
variante de la cabeza (dropout, capa oculta, lr, pesos de clase) entrena en
segundos sobre vectores, no sobre imagenes. Un fine-tune completo cuesta ~16 s
por epoca en CPU; esto prueba decenas de variantes en minutos.

Reglas para que el resultado sea defendible:
  * Se elige por F1 macro en VAL (media de varias semillas). TEST no se lee.
  * El F1 macro (no la exactitud) castiga ignorar las clases pequenas.
  * Misma particion (por casi-duplicados) para todas las variantes.

Normalizacion evaluada (datos.cargar_imagen ya hace exif_transpose, RGB y pad
cuadrado sin deformar):
  * "pad":      la imagen completa.
  * "recorte":  recorte central del 85 % antes de escalar, quita los bordes de
                interfaz que dejan las capturas de Instagram.
Limpieza evaluada: con y sin la clase `otra_forma` (60 fotos, la mas ruidosa).
"""

import argparse
import datetime
import itertools
import json
import time
from pathlib import Path

import numpy as np

from . import datos, metricas
from .__main__ import _particionar
from .busqueda_clinica import SALTO_SEMILLA, _base, _grupos, _imagenes, embeddings
from .config import RUTA_POR_DEFECTO, cargar_config, exigir_fuera_del_repo

TAREA = "forma"
ARQUITECTURAS = ["MobileNetV3Small", "EfficientNetB0"]
NORMALIZACIONES = ["pad", "recorte"]
VISTAS = 5  # vistas aumentadas por imagen de train (una por epoca, en ciclo)
EPOCAS = 40
PACIENCIA = 5
RECORTE = 0.85
REJILLA = {
    "dropout": [0.2, 0.5],
    "capas_ocultas": [0, 1],  # 0 = lineal sobre el embedding; 1 = 256 unidades
    "lr": [1e-3, 3e-4],
    "pesos": ["balanceado", "ninguno"],
}


def recortar_centro(x: np.ndarray, fraccion: float) -> np.ndarray:
    """Recorte central de `fraccion` del lado y reescalado al tamano original."""
    import tensorflow as tf

    n, lado = x.shape[0], x.shape[1]
    corte = int(round(lado * fraccion))
    o = (lado - corte) // 2
    c = x[:, o:o + corte, o:o + corte, :]
    return tf.image.resize(c.astype("float32"), (lado, lado)).numpy().clip(0, 255).astype("uint8")


def entrenar_cabeza(emb_tr: np.ndarray, y_tr, emb_val: np.ndarray, y_val, n_clases: int, p: dict, semilla: int):
    """Cabeza sobre embeddings. emb_tr: (1 + vistas, n, d), vista 0 limpia.
    Un fit por epoca con su vista; para por val_loss con restauracion."""
    import keras

    from . import modelo

    keras.backend.clear_session()
    modelo.fijar_determinismo(semilla)
    entrada = keras.Input((emb_tr.shape[-1],))
    cab = keras.Model(entrada, modelo.cabeza(entrada, n_clases, p["dropout"], p["capas_ocultas"], 256, "relu"))
    cab.compile(keras.optimizers.Adam(p["lr"]), "sparse_categorical_crossentropy")
    if p["pesos"] == "balanceado":
        w = datos.pesos_de_clase(list(y_tr), n_clases)
        peso = np.array([w[int(k)] for k in y_tr], np.float32)
    else:
        peso = np.ones(len(y_tr), np.float32)
    rng = np.random.default_rng(semilla)
    vistas = emb_tr[1:]
    mejor, mejores, espera = np.inf, None, 0
    for e in range(EPOCAS):
        o = rng.permutation(len(peso))
        cab.fit(vistas[e % len(vistas)][o], y_tr[o], sample_weight=peso[o], batch_size=32,
                epochs=1, shuffle=False, verbose=0)
        perdida = cab.evaluate(emb_val, y_val, verbose=0)
        if perdida < mejor:
            mejor, mejores, espera = perdida, cab.get_weights(), 0
        else:
            espera += 1
            if espera >= PACIENCIA:
                break
    cab.set_weights(mejores)
    return cab


def main() -> None:
    parser = argparse.ArgumentParser(prog="entrenamiento.busqueda_forma")
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--salida", type=Path, required=True)
    parser.add_argument("--semillas", type=int, default=3)
    parser.add_argument("--config", type=Path, default=RUTA_POR_DEFECTO)
    args = parser.parse_args()
    exigir_fuera_del_repo(args.salida, "--salida")

    cfg = cargar_config(args.config)
    raiz, salida = args.dataset / TAREA, args.salida / TAREA
    manifiesto, _ = _particionar(cfg, TAREA, raiz, salida, None)
    clases = manifiesto["clases"]
    # Solo train y val: test no se lee.
    items = {k: [a for a in manifiesto["archivos"] if a["particion"] == k] for k in ("train", "val")}
    y = {k: np.array([clases.index(a["clase"]) for a in v]) for k, v in items.items()}
    lado = cfg["imagen"]["lado"]
    x0 = {k: _imagenes(raiz, v, lado) for k, v in items.items()}
    semillas = [cfg["semilla"] + SALTO_SEMILLA * k for k in range(args.semillas)]
    claves = list(itertools.product(*REJILLA.values()))
    resultados = []

    for arq in ARQUITECTURAS:
        for norm in NORMALIZACIONES:
            t0 = time.perf_counter()
            x = {k: (recortar_centro(v, RECORTE) if norm == "recorte" else v) for k, v in x0.items()}
            e_val = embeddings(arq, x["val"], 0, cfg)[0]
            e_tr = [embeddings(arq, x["train"], VISTAS, cfg, "geometrico", k) for k in range(len(semillas))]
            print(f"embeddings {arq}/{norm}: {time.perf_counter() - t0:.0f} s", flush=True)
            for sin_otra in (False, True):
                # Limpieza: quitar `otra_forma` del problema (de train y de val).
                if sin_otra and "otra_forma" in clases:
                    cl = [c for c in clases if c != "otra_forma"]
                    idx = {k: y[k] != clases.index("otra_forma") for k in y}
                    remap = {clases.index(c): i for i, c in enumerate(cl)}
                    yy = {k: np.array([remap[v] for v in y[k][idx[k]]]) for k in y}
                    ev, et = e_val[idx["val"]], [e[:, idx["train"]] for e in e_tr]
                elif sin_otra:
                    continue
                else:
                    cl, yy, ev, et = clases, y, e_val, e_tr
                for valores in claves:
                    p = dict(zip(REJILLA, valores))
                    f1s, accs = [], []
                    for k, s in enumerate(semillas):
                        pr = entrenar_cabeza(et[k], yy["train"], ev, yy["val"], len(cl), p, s).predict(ev, verbose=0)
                        m = metricas.metricas(yy["val"], pr.argmax(1), cl)
                        f1s.append(m["f1_macro"])
                        accs.append(m["accuracy"])
                    r = {"arquitectura": arq, "normalizacion": norm, "sin_otra_forma": sin_otra, **p,
                         "f1_macro": round(float(np.mean(f1s)), 4), "desv": round(float(np.std(f1s)), 4),
                         "exactitud": round(float(np.mean(accs)), 4)}
                    resultados.append(r)
                    print(r, flush=True)

    resultados.sort(key=lambda r: -r["f1_macro"])
    informe = {"fecha": datetime.date.today().isoformat(), "semillas": semillas,
               "particion": {k: manifiesto[k] for k in ("huella", "semilla", "conteos")},
               "criterio": "F1 macro en val, media de semillas; test no se lee",
               "resultados": resultados}
    (salida / "busqueda_forma.json").write_text(json.dumps(informe, indent=2, ensure_ascii=False))
    filas = ["| # | arquitectura | norm. | sin otra_forma | dropout | capas | lr | pesos | F1 macro (val) | exactitud |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for i, r in enumerate(resultados[:20], 1):
        filas.append(f"| {i} | {r['arquitectura']} | {r['normalizacion']} | {r['sin_otra_forma']} | {r['dropout']} | "
                     f"{r['capas_ocultas']} | {r['lr']} | {r['pesos']} | {r['f1_macro']:.3f} ± {r['desv']:.3f} | {r['exactitud']:.3f} |")
    (salida / "busqueda_forma.md").write_text("\n".join(filas) + "\n")
    print(f"listo: {salida / 'busqueda_forma.md'}")


if __name__ == "__main__":
    main()
