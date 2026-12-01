"""QA de mejora-cabezal-cnn: casos que los tests del cambio no cubren.

Necesita TensorFlow y los pesos ImageNet de MobileNetV3Small en la cache de
Keras (~/.keras/models); sin ellos, se salta lo que los usa.
"""

import copy
import json
import math
from pathlib import Path

import pytest

keras = pytest.importorskip("keras")
pytest.importorskip("tensorflow")

from entrenamiento import experimentos_cabeza as ex, modelo  # noqa: E402
from entrenamiento.config import _validar, cargar_config  # noqa: E402

PESOS = Path.home() / ".keras" / "models" / "weights_mobilenet_v3_small_224_1.0_float_no_top_v2.h5"
con_pesos = pytest.mark.skipif(not PESOS.exists(), reason="sin pesos ImageNet de MobileNetV3Small en cache")


# --- (1) capas_ocultas = 0 es el modelo 0.1.0 ----------------------------------

@con_pesos
def test_construir_por_defecto_sigue_siendo_el_modelo_0_1_0():
    # busqueda_clinica._modelo_completo llama construir sin capas_ocultas: debe
    # seguir dando los 944.313 parametros del modelo instalado.
    m, _ = modelo.construir("MobileNetV3Small", 9, 224, 0.5)
    assert m.count_params() == 944_313
    assert [type(c).__name__ for c in m.layers[2:]] == ["Dropout", "Dense"]


@con_pesos
def test_una_capa_de_128_da_los_parametros_de_la_spec():
    m, _ = modelo.construir("MobileNetV3Small", 9, 224, 0.3, 1, 128, "relu")
    assert m.count_params() == 1_014_137


# --- (2) validacion: tipos sucios que los tests del cambio no prueban ---------

@pytest.fixture
def cfg():
    return cargar_config()


@pytest.mark.parametrize("clave,valor", [
    ("dropout", math.nan), ("dropout", math.inf), ("dropout", [0.2]),
    ("capas_ocultas", math.nan), ("unidades", 7), ("unidades", 1025), ("unidades", 0),
    ("activacion", " relu"), ("activacion", ["relu"]),
])
def test_cabeza_sucia_se_rechaza(cfg, clave, valor):
    malo = copy.deepcopy(cfg)
    malo["entrenamiento"][clave] = valor
    with pytest.raises(ValueError, match=f"entrenamiento.{clave}"):
        _validar(malo)


# --- (5) el arnes no elige con test -------------------------------------------

def _resumen(variantes, f1_val, f1_test):
    return {n: {"val": {"f1_macro": {"media": f1_val.get(n, 0.5)}},
                "test": {"f1_macro": {"media": f1_test.get(n, 0.5)}}} for n in variantes}


def test_etapa2_ignora_test_aunque_test_diga_lo_contrario():
    ent = {**cargar_config()["entrenamiento"], "dropout": 0.2, "capas_ocultas": 0, "fase1_epocas": 20,
           "paciencia": 5}
    v = ex.etapa1(ent)
    val = {"dropout_0.5": 0.7, "1_capa_256_relu": 0.7}
    a = ex.etapa2(v, _resumen(v, val, {}))
    b = ex.etapa2(v, _resumen(v, val, {n: (0.0 if n in val else 1.0) for n in v}))
    assert a == b


# --- arnes con la config actual del repo ---------------------------------------

def test_etapa1_con_la_config_del_repo_no_repite_variantes():
    # main() arma la etapa 1 desde config.toml. Con los defaults nuevos
    # (1 x 128 relu, dropout 0.3, 60 epocas) varias variantes son el baseline.
    v = ex.etapa1(cargar_config()["entrenamiento"])
    unicas = {tuple(sorted(p.items())) for p in v.values()}
    assert len(unicas) == len(v), sorted(n for n, p in v.items() if p == v["baseline"])


def test_etapa1_con_la_config_del_repo_mide_la_cabeza_sin_capa():
    v = ex.etapa1(cargar_config()["entrenamiento"])
    assert any(p["capas_ocultas"] == 0 for p in v.values())


# --- la receta adoptada en config.toml es una variante medida -----------------

def test_la_cabeza_adoptada_es_una_variante_medida():
    ent = cargar_config()["entrenamiento"]
    adoptada = {"dropout": ent["dropout"], "capas_ocultas": ent["capas_ocultas"], "unidades": ent["unidades"],
                "activacion": ent["activacion"], "epocas": ent["fase1_epocas"],
                # paciencia >= epocas no para, pero restore_best_weights restaura la mejor val_loss:
                # es la variante "parada" del arnes, no "sin_parada".
                "parada": True, "aumento": True}
    medidas = json.loads((Path(__file__).parents[1] / "docs" / "experimentos-cabeza.json").read_text())
    assert adoptada in [v["params"] for v in medidas["variantes"].values()]
