"""Regla de seleccion de la busqueda. Necesita TensorFlow (el modulo lo importa)."""

import pytest

pytest.importorskip("tensorflow")
from entrenamiento.busqueda_clinica import _elegir_variante, elegir_aumento, ganadora  # noqa: E402


def corrida(etapa, f1, ll=1.0):
    return {"etapa": etapa, "f1_macro": f1, "log_loss": ll}


def test_fine_tuning_que_gana_por_ruido_no_se_elige():
    # Caso real del 2026-11-17: 0.6653 frente a 0.6651.
    c = [corrida("2-cabeza", 0.6651, 1.0577), corrida("3-fine-tuning", 0.6653, 1.0576)]
    assert ganadora(c, 0.01)["etapa"] == "2-cabeza"


def test_fine_tuning_que_supera_el_margen_se_elige():
    c = [corrida("2-cabeza", 0.60), corrida("3-fine-tuning", 0.65)]
    assert ganadora(c, 0.01)["etapa"] == "3-fine-tuning"


def test_empate_en_f1_lo_rompe_la_log_loss():
    c = [corrida("1-arquitectura", 0.6, 1.2), corrida("2-cabeza", 0.6, 1.1)]
    assert ganadora(c, 0.01)["log_loss"] == 1.1


def test_variante_mas_chica_que_no_degrada():
    f = {"int8_dinamica": {"delta_f1": 0.03, "coincidencia_argmax": 0.9, "max_abs_dif": 0.1},
         "float16": {"delta_f1": 0.0, "coincidencia_argmax": 0.995, "max_abs_dif": 0.01},
         "float32": {"delta_f1": 0.0, "coincidencia_argmax": 1.0, "max_abs_dif": 0.0}}
    assert _elegir_variante(f, 0.01, 0.05) == "float16"
    f["float16"]["coincidencia_argmax"] = 0.98
    assert _elegir_variante(f, 0.01, 0.05) == "float32"


def test_cuantizada_que_conserva_el_argmax_pero_deforma_la_probabilidad_se_rechaza():
    # Caso real del 2026-11-17 (int8 sobre train+val).
    f = {"int8_dinamica": {"delta_f1": 0.004, "coincidencia_argmax": 0.996, "max_abs_dif": 0.685},
         "float16": {"delta_f1": 0.0, "coincidencia_argmax": 1.0, "max_abs_dif": 0.012},
         "float32": {"delta_f1": 0.0, "coincidencia_argmax": 1.0, "max_abs_dif": 0.0}}
    assert _elegir_variante(f, 0.01, 0.05) == "float16"


def _rob(aumento, f1, cobertura, peor=0.9):
    return {"aumento": aumento, "limpia": {"f1_macro": f1}, "mezcla": {"cobertura_mezcla": cobertura},
            "peor_precision": peor}


def test_aumento_elegido_por_cobertura_en_fotos_degradadas_dentro_del_margen():
    r = [_rob("ninguno", 0.665, 0.14), _rob("geometrico", 0.645, 0.30), _rob("degradacion", 0.660, 0.24)]
    # geometrico cubre mas pero pierde 0,02 de F1 limpia: fuera del margen.
    assert elegir_aumento(r, 0.01, 0.85) == "degradacion"


def test_aumento_empatado_en_cobertura_gana_el_mas_simple():
    r = [_rob("ninguno", 0.66, 0.2), _rob("degradacion", 0.665, 0.2)]
    assert elegir_aumento(r, 0.01, 0.85) == "ninguno"


def test_aumento_que_inventa_en_alguna_degradacion_no_se_elige():
    # Caso de la CV del 2026-11-17 (medias de 3 sorteos).
    r = [_rob("ninguno", 0.665, 0.150, 0.750), _rob("geometrico", 0.657, 0.213, 0.785),
         _rob("degradacion", 0.643, 0.218, 0.865)]
    assert elegir_aumento(r, 0.01, 0.85) == "degradacion"


def test_si_ninguno_es_seguro_gana_el_menos_inseguro():
    r = [_rob("ninguno", 0.665, 0.150, 0.70), _rob("geometrico", 0.657, 0.213, 0.80)]
    assert elegir_aumento(r, 0.01, 0.85) == "geometrico"


def test_mismo_aumento_pasa():
    from entrenamiento.busqueda_clinica import exigir_mismo_aumento

    exigir_mismo_aumento({"brillo": 0.2, "traslacion": 0.1}, {"traslacion": 0.1, "brillo": 0.2}, "busqueda.json")


@pytest.mark.parametrize("guardado", [{"brillo": 0.3, "traslacion": 0.1}, {"traslacion": 0.1}])
def test_final_falla_si_el_aumento_cambio(guardado):
    from entrenamiento.busqueda_clinica import exigir_mismo_aumento

    with pytest.raises(ValueError, match="robustez.json se genero con"):
        exigir_mismo_aumento(guardado, {"brillo": 0.2, "traslacion": 0.1}, "robustez.json")


def test_sin_aumento_guardado_pide_repetir_y_no_restaurar():
    # Archivo anterior al 2026-11-30: no hay [aumento] que restaurar.
    from entrenamiento.busqueda_clinica import exigir_mismo_aumento

    with pytest.raises(ValueError, match="no hay aumento que restaurar. Repite buscar") as e:
        exigir_mismo_aumento(None, {"brillo": 0.2}, "robustez.json")
    assert "restaura ese" not in str(e.value)


def test_busqueda_json_guarda_el_aumento(tmp_path):
    import json

    from entrenamiento.busqueda_clinica import _guardar

    aumento = {"rotacion": 0.05, "brillo": 0.2}
    _guardar(tmp_path, {"huella": "h"}, aumento, [])
    assert json.loads((tmp_path / "busqueda.json").read_text())["aumento"] == aumento


# --- cableado de exigir_mismo_aumento en robustez() y final() -----------------
# JSON fabricados en tmp_path; las etapas caras se sustituyen: si una guarda
# desaparece, el stub de _imagenes falla o el error deja de ser ValueError.

AUMENTO = {"rotacion": 0.05, "zoom": 0.1, "contraste": 0.2, "traslacion": 0.1, "brillo": 0.2}
CABEZA = {"vistas": 0, "lr": 1e-3, "dropout": 0.2, "suavizado": 0.0, "pesos_clase": False}


def _cfg_min():
    return {"semilla": 7, "aumento": dict(AUMENTO), "imagen": {"lado": 8}, "umbral": {"precision_objetivo": 0.9},
            "busqueda_clinica": {"margen_fine_tuning": 0.02, "pliegues": 2, "vistas": [0, 2],
                                 "repeticiones_aumento": 1, "margen_aumento": 0.02,
                                 "precision_minima_por_conjunto": 0.8, "brillo_minimo": 40}}


def _escribir(carpeta, nombre, datos):
    import json

    (carpeta / nombre).write_text(json.dumps(datos))


def _busqueda(aumento):
    corrida = {"etapa": "2-cabeza", "arquitectura": "MobileNetV3Small", **CABEZA,
               "f1_macro": 0.5, "log_loss": 1.0, "epocas": 3}
    d = {"particion_huella": "h", "corridas": [corrida]}
    if aumento is not None:
        d["aumento"] = aumento
    return d


@pytest.fixture
def sin_imagenes(monkeypatch):
    import entrenamiento.busqueda_clinica as bc

    def prohibido(*a, **k):
        raise AssertionError("no debe cargar imagenes: la guarda de aumento tenia que cortar antes")

    monkeypatch.setattr(bc, "_imagenes", prohibido)
    monkeypatch.setattr(bc, "_grupos", lambda m: ([{"clase": "a"}, {"clase": "b"}], []))
    monkeypatch.setattr(bc.datos, "pliegues", lambda *a, **k: [])
    return bc


def test_robustez_rechaza_busqueda_sin_aumento(tmp_path, sin_imagenes):
    _escribir(tmp_path, "busqueda.json", _busqueda(None))
    with pytest.raises(ValueError, match="busqueda.json no guarda"):
        sin_imagenes.robustez(_cfg_min(), {"huella": "h", "clases": ["a", "b"]}, tmp_path, tmp_path)


def test_final_rechaza_busqueda_sin_aumento(tmp_path, sin_imagenes):
    _escribir(tmp_path, "busqueda.json", _busqueda(None))
    with pytest.raises(ValueError, match="busqueda.json no guarda"):
        sin_imagenes.final(_cfg_min(), {"huella": "h", "clases": ["a", "b"]}, {}, tmp_path, tmp_path)


def test_final_rechaza_robustez_sin_aumento_cfg(tmp_path, sin_imagenes):
    _escribir(tmp_path, "busqueda.json", _busqueda(AUMENTO))
    _escribir(tmp_path, "robustez.json", {"particion_huella": "h", "arquitectura": "MobileNetV3Small",
                                          "elegido": "ninguno", "resultados": []})
    with pytest.raises(ValueError, match="robustez.json no guarda"):
        sin_imagenes.final(_cfg_min(), {"huella": "h", "clases": ["a", "b"]}, {}, tmp_path, tmp_path)


def test_robustez_escribe_aumento_cfg(tmp_path, monkeypatch):
    import json

    import numpy as np

    import entrenamiento.busqueda_clinica as bc

    mezcla = {"cobertura_mezcla": 0.5,
              "por_conjunto": {"limpia": {"precision_aceptadas": 0.9, "f1_macro": 0.5, "cobertura": 0.5}}}
    monkeypatch.setattr(bc, "_grupos", lambda m: ([{"clase": "a"}, {"clase": "b"}], []))
    monkeypatch.setattr(bc.datos, "pliegues", lambda *a, **k: [])
    monkeypatch.setattr(bc, "_imagenes", lambda *a: np.zeros((2, 8, 8, 3)))
    monkeypatch.setattr(bc, "conjuntos_degradados", lambda *a: ({}, {}))
    monkeypatch.setattr(bc, "embeddings", lambda *a, **k: None)
    monkeypatch.setattr(bc, "cv_cabeza", lambda *a: ({"f1_macro": 0.5, "epocas": 1}, None))
    monkeypatch.setattr(bc, "oof_conjuntos", lambda *a: {})
    monkeypatch.setattr(bc.metricas, "calibrar_mezcla", lambda *a: mezcla)
    _escribir(tmp_path, "busqueda.json", _busqueda(AUMENTO))
    cfg = _cfg_min()
    bc.robustez(cfg, {"huella": "h", "clases": ["a", "b"]}, tmp_path, tmp_path)
    assert json.loads((tmp_path / "robustez.json").read_text())["aumento_cfg"] == cfg["aumento"]
