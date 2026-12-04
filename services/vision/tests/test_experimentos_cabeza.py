"""Seleccion de experimentos_cabeza: veredicto y combinaciones, solo con val.

Necesita TensorFlow (el modulo lo importa); sin el, se salta. Sin fotos.
"""

import pytest

pytest.importorskip("tensorflow")

from entrenamiento import experimentos_cabeza as ex  # noqa: E402
from entrenamiento.config import cargar_config  # noqa: E402

# Receta con la que se midio docs/experimentos-cabeza.md. Se fija aqui y no se
# lee de config.toml: ahi vive la receta adoptada, que cambia con cada
# decision, y los tests del arnes no deben moverse con ella.
ENT = {**cargar_config()["entrenamiento"], "dropout": 0.2, "capas_ocultas": 0, "unidades": 128,
       "activacion": "relu", "fase1_epocas": 20, "paciencia": 5}


def test_el_baseline_es_la_receta_medida():
    b = ex.etapa1(ENT)["baseline"]
    assert (b["dropout"], b["capas_ocultas"], b["epocas"], b["parada"], b["aumento"]) == \
           (ENT["dropout"], ENT["capas_ocultas"], ENT["fase1_epocas"], True, True)


def test_cada_variante_de_etapa1_esta_en_algun_eje():
    assert set(ex.etapa1(ENT)) == {n for vs in ex.EJES.values() for n in vs}


@pytest.mark.parametrize("variante,supera", [
    ([0.615, 0.625, 0.605], False),  # +0,015 estable: bajo el piso de 0,02
    ([0.65, 0.66, 0.64], True),   # +0,05 estable
    ([0.70, 0.58, 0.67], False),  # +0,05 de media, pero con un ee de ~0,04
])
def test_veredicto(variante, supera):
    assert ex.veredicto(variante, [0.60, 0.61, 0.59])["supera"] is supera


def _resumen(f1: dict[str, float]) -> dict:
    return {n: {"val": {"f1_macro": {"media": f1.get(n, 0.5)}}} for n in ex.etapa1(ENT)}


def test_etapa2_combina_los_mejores_de_cada_eje_y_su_gemela_sin_capa():
    v = ex.etapa1(ENT)
    combos = ex.etapa2(v, _resumen({"dropout_0.5": 0.7, "2_capas_128_relu": 0.7, "1_capa_256_relu": 0.7,
                                    "1_capa_128_gelu": 0.7, "sin_aumento": 0.7}))
    assert combos == {
        f"combo_{c}_capas": {"dropout": 0.5, "parada": True, "epocas": ENT["fase1_epocas"], "aumento": False,
                             "capas_ocultas": c, **({"unidades": 256, "activacion": "gelu"} if c else
                                                    {"unidades": ENT["unidades"], "activacion": ENT["activacion"]})}
        for c in (2, 0)
    }


def test_etapa2_no_repite_una_variante_ya_medida():
    # Si gana el baseline en sus ejes, la combinacion sin capa es el baseline
    # (unidades y activacion no cuentan sin capa) y la de una capa es la
    # variante de etapa 1 que gano unidades y activacion: nada nuevo que medir.
    assert ex.etapa2(ex.etapa1(ENT), _resumen({"baseline": 0.9, "1_capa_256_relu": 0.6})) == {}


def test_tabla_md_una_fila_por_variante_con_media_y_desv():
    corridas = [{"epocas_efectivas": e, "segundos": 1.0,
                 "val": {"accuracy": f, "precision_macro": f, "recall_macro": f, "f1_macro": f,
                         "por_clase": {"linea_beau": {"recall": f}}}}
                for e, f in ((10, 0.5), (12, 0.7))]
    v = {"etapa": 1, "parametros": 944313, "resumen": ex.resumir(corridas, ["linea_beau"]),
         "veredicto": ex.veredicto([0.5, 0.7], [0.5, 0.7])}
    md = ex.tabla_md({"variantes": {"baseline": v, "dropout_0.5": v}})
    filas = [f for f in md.splitlines() if f.startswith("| baseline") or f.startswith("| dropout_0.5")]
    assert len(filas) == 4  # 2 en la tabla principal, 2 en la de recall
    assert "| 944,313 | 11.0 | 0.600 ± 0.141 |" in filas[0]
    assert filas[0].endswith("| +0.000 (0.000) | no |")
    assert filas[2] == "| baseline | 0.60 |"
    assert "test" not in md


def _sinteticos():
    import numpy as np

    rng = np.random.default_rng(0)
    clases = ["a", "b", "c"]
    y = {k: np.arange(n) % 3 for k, n in (("train", 30), ("val", 12), ("test", 12))}
    centro = rng.normal(size=(3, 16))
    emb = {k: (centro[v] + rng.normal(size=(len(v), 16))).astype("float32") for k, v in y.items()}
    # vista 0 limpia + 4 vistas "aumentadas" (ruido)
    emb_train = np.stack([emb["train"]] + [emb["train"] + rng.normal(scale=0.3, size=emb["train"].shape)
                                           for _ in range(4)]).astype("float32")
    return emb_train, y, {"val": emb["val"]}, clases


@pytest.mark.parametrize("nombre", ["baseline", "sin_parada_20", "2_capas_128_relu", "sin_aumento"])
def test_correr_es_determinista(nombre):
    emb_train, y, emb, clases = _sinteticos()
    p = ex.etapa1(ENT)[nombre]
    a, b = (ex.correr(p, emb_train, y, emb, ENT, clases, 7) for _ in range(2))
    assert {k: a[k] for k in ("val", "epocas_efectivas")} == {k: b[k] for k in ("val", "epocas_efectivas")}
    assert "test" not in a
    assert a["epocas_corridas"] <= p["epocas"]
    if not p["parada"]:
        assert a["epocas_corridas"] == a["epocas_efectivas"] == p["epocas"]


def test_la_parada_corta_por_paciencia_y_restaura_la_mejor():
    emb_train, y, emb, clases = _sinteticos()
    # Etiquetas de val corridas una clase y LR alta: en cuanto aprende train, val_loss sube.
    y = {**y, "val": (y["val"] + 1) % 3}
    r = ex.correr({**ex.etapa1(ENT)[f"parada_{ex.EPOCAS_LARGAS}"]}, emb_train, y, emb,
                  {**ENT, "fase1_lr": 0.1}, clases, 7)
    assert r["epocas_corridas"] < ex.EPOCAS_LARGAS
    assert r["epocas_corridas"] == r["epocas_efectivas"] + ENT["paciencia"]


def test_main_no_lee_test(tmp_path, monkeypatch):
    # QA 2026-11-30: el arnes cargaba las fotos de test e informaba su F1 por variante.
    import json

    import numpy as np

    archivos = [{"archivo": f"{p}{i}.jpg", "clase": c, "particion": p}
                for p in ("train", "val", "test") for i, c in enumerate(["linea_beau", "otra"] * 2)]
    monkeypatch.setattr(ex, "_particionar", lambda *a: ({"archivos": archivos, "clases": ["linea_beau", "otra"],
                                                         "huella": "h", "semilla": 1, "conteos": {}}, {}))

    def imagenes(raiz, items, lado):
        assert all(i["particion"] != "test" for i in items), "el arnes cargo fotos de test"
        return np.zeros((len(items), 4, 4, 3))

    monkeypatch.setattr(ex, "_imagenes", imagenes)
    monkeypatch.setattr(ex, "embeddings", lambda arq, x, vistas, *a: np.zeros((1 + vistas, len(x), 8)))
    monkeypatch.setattr(ex, "_base", lambda *a: type("B", (), {"count_params": lambda self: 1})())
    val = {"accuracy": 0.5, "precision_macro": 0.5, "recall_macro": 0.5, "f1_macro": 0.5,
           "por_clase": {c: {"recall": 0.5} for c in ex.cargar_config()["tareas"]["estado_clinico"]["clases"]},
           "matriz_confusion": [[1, 1], [1, 1]]}
    monkeypatch.setattr(ex, "correr", lambda p, *a: {"epocas_efectivas": 1, "segundos": 0.0,
                                                     "parametros_cabeza": 1, "val": val})
    monkeypatch.setattr("sys.argv", ["x", "--dataset", str(tmp_path), "--series", "s.csv",
                                     "--salida", str(tmp_path), "--semillas", "2"])
    (tmp_path / "estado_clinico").mkdir()
    ex.main()
    informe = json.loads((tmp_path / "estado_clinico" / "experimentos_cabeza.json").read_text())
    assert not [k for v in informe["variantes"].values() for k in v["resumen"] if k == "test"]
