"""Modelo final de forma de unas con la configuracion ganadora de busqueda_forma.

  python -m entrenamiento.final_forma --dataset DIR --salida DIR

Configuracion (ganadora en val, ver busqueda_forma.md): MobileNetV3Small
congelada + cabeza de 1 capa oculta (256), dropout 0.2, lr 1e-3, pesos de
clase balanceados, sin la clase `otra_forma`. Test se lee UNA vez, al final.
Escribe <salida>/forma/exportado/{modelo.keras, etiquetas.json, metadatos.json}
y final_forma.json con la tabla de val por umbral.
"""

import argparse
import datetime
import json
from pathlib import Path

import keras
import numpy as np
import tensorflow as tf

from . import metricas
from .__main__ import _particionar
from .busqueda_clinica import _base, _imagenes, embeddings
from .busqueda_forma import entrenar_cabeza
from .config import RUTA_POR_DEFECTO, cargar_config, exigir_fuera_del_repo

TAREA, ARQ, EXCLUIDA = "forma", "MobileNetV3Small", "otra_forma"
P = {"dropout": 0.2, "capas_ocultas": 1, "lr": 1e-3, "pesos": "balanceado"}
UMBRALES = (0.5, 0.6, 0.7)


def main() -> None:
    ap = argparse.ArgumentParser(prog="entrenamiento.final_forma")
    ap.add_argument("--dataset", type=Path, required=True)
    ap.add_argument("--salida", type=Path, required=True)
    ap.add_argument("--config", type=Path, default=RUTA_POR_DEFECTO)
    a = ap.parse_args()
    exigir_fuera_del_repo(a.salida, "--salida")
    cfg = cargar_config(a.config)
    raiz, salida = a.dataset / TAREA, a.salida / TAREA
    man, _ = _particionar(cfg, TAREA, raiz, salida, None)
    clases = [c for c in man["clases"] if c != EXCLUIDA]
    lado = cfg["imagen"]["lado"]
    items = {k: [i for i in man["archivos"] if i["particion"] == k and i["clase"] in clases]
             for k in ("train", "val", "test")}
    y = {k: np.array([clases.index(i["clase"]) for i in v]) for k, v in items.items()}
    x = {k: _imagenes(raiz, v, lado) for k, v in items.items()}
    e_tr = embeddings(ARQ, x["train"], 5, cfg)
    e = {k: embeddings(ARQ, x[k], 0, cfg)[0] for k in ("val", "test")}
    cab = entrenar_cabeza(e_tr, y["train"], e["val"], y["val"], len(clases), P, cfg["semilla"])
    p = {k: cab.predict(e[k], verbose=0) for k in e}

    def tabla(pr, yy):
        fila = {"modelo": metricas.metricas(yy, pr.argmax(1), clases)}
        for u in UMBRALES:
            fila[str(u)] = metricas.evaluar_umbral(pr, yy, u)
        return fila

    val, test = tabla(p["val"], y["val"]), tabla(p["test"], y["test"])
    umbral_cal = metricas.calibrar_umbral(p["val"], y["val"], cfg["umbral"]["precision_objetivo"])
    val["calibrado"] = metricas.evaluar_umbral(p["val"], y["val"], umbral_cal)

    # Modelo completo (imagen -> probabilidades) con la base congelada.
    keras.backend.clear_session()
    base = _base(ARQ, lado)
    base.trainable = False
    entrada = keras.Input((lado, lado, 3))
    completo = keras.Model(entrada, cab(base(entrada, training=False)))
    destino = salida / "exportado"
    destino.mkdir(exist_ok=True)
    completo.save(destino / "modelo.keras")
    try:
        completo.export(destino / "modelo.tflite", format="litert")
        tflite = "modelo.tflite"
    except Exception as ex:
        tflite = f"no exportado: {type(ex).__name__}: {ex}"
    (destino / "etiquetas.json").write_text(json.dumps({str(i): c for i, c in enumerate(clases)}, indent=2))
    conf = cfg["tareas"][TAREA].get("confianza_minima_forma", 0.6)
    meta = {
        "model": {"name": f"nuravision-{TAREA}-{ARQ}", "version": cfg["version"], "seed": cfg["semilla"]},
        "tarea": TAREA,
        "confianza_minima_forma": conf,
        "clases_no_fiables": {"otra_forma": "excluida_del_entrenamiento", "stiletto": "pocas_fotos"},
        "entrada": {"lado": lado, "normalizacion": "entrenamiento.datos.cargar_imagen: exif_transpose, RGB, pad a cuadrado; float32 0-255"},
        "tflite": tflite,
        "particion_huella": man["huella"],
        "hiperparametros": {"arquitectura": ARQ, **P},
        "metricas_val": val["modelo"],
        "metricas_test": test["modelo"],
        "fecha": datetime.date.today().isoformat(),
        "disclaimer": "Las metricas no condicionan la instalacion y no miden fotos de clientas.",
    }
    (destino / "metadatos.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False))
    (salida / "final_forma.json").write_text(json.dumps(
        {"clases": clases, "val": val, "test": test, "umbral_calibrado": umbral_cal,
         "entorno": {"tensorflow": tf.__version__, "keras": keras.__version__}}, indent=2, ensure_ascii=False))
    for u in (*map(str, UMBRALES), "calibrado"):
        print("val", u, val[u])
    print("test", test["modelo"])


if __name__ == "__main__":
    main()
