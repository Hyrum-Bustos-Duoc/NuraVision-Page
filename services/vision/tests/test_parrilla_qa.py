"""Pasada independiente de nv-qa (T5, 2026-11-30) sobre la parrilla de
cabezales (openspec/changes/mejora-cabezal-cnn). Casos que test_parrilla.py
no cubre. Los xfail(strict=True) documentan fallos reportados: cuando se
arreglen, pasan a XPASS y la suite falla, para quitar la marca.
"""

import copy
import json
import tomllib

import pytest

pytest.importorskip("keras")
pytest.importorskip("tensorflow")

import entrenamiento.busqueda_clinica as bc  # noqa: E402
from entrenamiento import config as C  # noqa: E402

BASE = tomllib.loads(C.RUTA_POR_DEFECTO.read_text())
CLASES = BASE["tareas"]["estado_clinico"]["clases"]
REVISION = BASE["tareas"]["estado_clinico"]["revision_profesional"]
SEMILLAS = BASE["busqueda_clinica"]["semillas_confirmacion"]


def _validar(**busqueda):
    cfg = copy.deepcopy(BASE)
    cfg["busqueda_clinica"].update(busqueda)
    C._validar(cfg)


def _fila(cid, semilla, f1, recall=None, base=False):
    return {"fase": "confirmacion", "config_id": cid, "es_baseline": base, "semilla": semilla, "f1_macro": f1,
            "recall_por_clase": {c: 0.5 for c in CLASES} | (recall or {}), "parametros": 1}


def _filas(deltas, recall=None, recall_base=None):
    return ([_fila("b", s, 0.60, recall_base, base=True) for s in SEMILLAS]
            + [_fila("v", s, 0.60 + d, recall) for s, d in zip(SEMILLAS, deltas)])


# --- regla D3: limites ---------------------------------------------------------

def test_margen_exacto_en_las_tres_semillas_se_adopta():
    # >= margen, no >: 0,61 - 0,60 = 0,00999... en coma flotante.
    assert bc.veredicto(_filas((0.01, 0.01, 0.01)), REVISION, 0.01, SEMILLAS)["adoptada"] == "v"


def test_recall_medio_igual_no_veta_y_una_milesima_menos_si():
    igual = _filas((0.02,) * 3, {"mancha_blanca": 0.5})
    assert bc.veredicto(igual, REVISION, 0.01, SEMILLAS)["adoptada"] == "v"
    baja = _filas((0.02,) * 3, {"mancha_blanca": 0.499})
    assert bc.veredicto(baja, REVISION, 0.01, SEMILLAS)["adoptada"] is None


def test_recall_compensado_entre_semillas_usa_la_media():
    # D3.2 habla de la media en las 3 semillas: bajar en una y subir en otra no veta.
    filas = [_fila("b", s, 0.60, base=True) for s in SEMILLAS]
    filas += [_fila("v", s, 0.62, {"onicolisis": r}) for s, r in zip(SEMILLAS, (0.4, 0.6, 0.5))]
    assert bc.veredicto(filas, REVISION, 0.01, SEMILLAS)["adoptada"] == "v"


def test_motivo_de_rechazo_no_se_contradice_con_el_margen():
    motivos = bc.veredicto(_filas((0.02, 0.02, 0.0096)), REVISION, 0.01, SEMILLAS)["candidatas"]["v"]["motivos"]
    assert motivos and "+0,010 < 0,01" not in motivos[0]


def test_robustez_sin_aumento_seguro_descarta_la_adoptada():
    # elegir_aumento cae al "menos inseguro" si ninguno llega a 0,85: el paso 4
    # debe vetar igual.
    ver = bc.veredicto(_filas((0.02,) * 3), REVISION, 0.01, SEMILLAS)
    rob = {"resultados": [{"aumento": a, "peor_precision": p, "limpia": {"f1_macro": 0.6},
                           "mezcla": {"cobertura_mezcla": 0.5}}
                          for a, p in (("ninguno", 0.80), ("geometrico", 0.84), ("degradacion", 0.70))]}
    rob["elegido"] = bc.elegir_aumento(rob["resultados"], 0.01, 0.85)
    assert rob["elegido"] == "geometrico"
    assert bc.veredicto_con_robustez(ver, rob, 0.85)["adoptada"] is None


# --- final exige robustez de la MISMA variante -----------------------------------

def _salida(tmp_path, adoptada_robustez):
    cid = "c1-u64-relu-d0.4-v8-es0"
    fila = {"fase": "cribado", "config_id": cid, "capas_ocultas": 1, "unidades": 64, "activacion": "relu",
            "dropout": 0.4, "vistas": 8, "early_stopping": False, "epocas": 60, "f1_macro": 0.7, "log_loss": 1.0}
    (tmp_path / "parrilla.json").write_text(json.dumps({
        "particion_huella": "h", "aumento": BASE["aumento"], "arquitectura": "MobileNetV3Small",
        "fijos": bc.FIJOS_0_1_0, "filas": [fila], "veredicto": {"adoptada": cid, "texto": "x", "candidatas": {}}}))
    (tmp_path / "robustez.json").write_text(json.dumps({
        "particion_huella": "h", "arquitectura": "MobileNetV3Small", "aumento_cfg": BASE["aumento"],
        "elegido": "ninguno", "resultados": [],
        "veredicto_parrilla": {"adoptada": adoptada_robustez, "texto": "x", "candidatas": {}}}))


@pytest.mark.parametrize("adoptada_robustez", [None, "c0-d0.3-v8-es0"],
                         ids=["robustez-la-descarto", "robustez-de-otra-variante"])
def test_final_se_niega_sin_robustez_de_la_misma_variante(tmp_path, monkeypatch, adoptada_robustez):
    _salida(tmp_path, adoptada_robustez)
    monkeypatch.setattr(bc, "_imagenes", lambda *a: pytest.fail("final no debe cargar fotos antes de negarse"))
    with pytest.raises(ValueError, match="robustez.json no la confirma"):
        bc.final(copy.deepcopy(BASE),{"huella": "h", "clases": CLASES, "archivos": []}, {}, tmp_path, tmp_path)


def test_early_stopping_falso_de_la_adoptada_llega_a_robustez_y_final(tmp_path):
    _salida(tmp_path, None)
    g, _ = bc.cabeza_elegida(tmp_path, {"huella": "h"}, BASE)
    p = bc._params(g)
    assert p["early_stopping"] is False and p["capas_ocultas"] == 1 and p["lr"] == 1e-3 and p["suavizado"] == 0.1


# --- validacion de [busqueda_clinica] ------------------------------------------

@pytest.mark.parametrize("vistas", [[], [-1], ["8"]])
def test_vistas_fuera_de_dominio_se_rechaza(vistas):
    with pytest.raises(ValueError, match="vistas"):
        _validar(vistas=vistas)


def test_valores_repetidos_se_rechazan_o_no_duplican_filas():
    b = {**BASE["busqueda_clinica"], "capas_ocultas": [0, 1, 1]}
    try:
        _validar(capas_ocultas=[0, 1, 1])
    except ValueError:
        return
    ids = [bc.config_id(p) for p in bc.configuraciones(b)]
    assert len(ids) == len(set(ids))


def test_cribado_por_ejes_respeta_el_dominio_de_config():
    b = {**BASE["busqueda_clinica"], "capas_ocultas": [0], "unidades": [64], "activacion": ["tanh"]}
    configs = bc.configuraciones_por_eje(b)
    assert all(p["capas_ocultas"] in b["capas_ocultas"] for p in configs)


def test_final_rechaza_robustez_de_otra_cabeza(tmp_path, monkeypatch):
    # robustez.json de la misma arquitectura pero con otra cabeza (otro dropout).
    corrida = {"etapa": "2-cabeza", "arquitectura": "MobileNetV3Small", "vistas": 0, "lr": 1e-3, "dropout": 0.5,
               "suavizado": 0.1, "pesos_clase": True, "f1_macro": 0.6, "log_loss": 1.0, "epocas": 3}
    (tmp_path / "busqueda.json").write_text(json.dumps(
        {"particion_huella": "h", "aumento": BASE["aumento"], "corridas": [corrida]}))
    otra = {**bc._params(corrida), "dropout": 0.2}
    del otra["vistas"]
    (tmp_path / "robustez.json").write_text(json.dumps({
        "particion_huella": "h", "arquitectura": "MobileNetV3Small", "aumento_cfg": BASE["aumento"],
        "cabeza": otra, "elegido": "ninguno", "resultados": []}))
    monkeypatch.setattr(bc, "_imagenes", lambda *a: pytest.fail("final no debe cargar fotos antes de negarse"))
    with pytest.raises(ValueError, match="robustez.json se corrio con la cabeza"):
        bc.final(copy.deepcopy(BASE), {"huella": "h", "clases": CLASES, "archivos": []}, {}, tmp_path, tmp_path)
