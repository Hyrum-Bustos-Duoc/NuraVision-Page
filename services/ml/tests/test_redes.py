"""LSTM y TCN: no fuga en el origen 2025-11, escalado con el pasado, horizonte directo,
determinismo y fallo controlado. Entrenan de verdad con configuraciones chicas del espacio."""

from datetime import date

import numpy as np
import pytest

from comun import CORTE, ORIGEN
from ventas_ml import redes
from ventas_ml.redes import DIAS_HORIZONTE, EntrenamientoFallido, predecir_dias, predictor
from ventas_ml.serie import Serie

CONFIGS = {
    "lstm": {"capas": 1, "neuronas": 16, "dropout": 0.1, "lr": 0.003, "ventana_dias": 28},
    "tcn": {"kernel": 2, "dilataciones": [1, 2, 4, 8], "canales": 16, "dropout": 0.1, "lr": 0.003},
}


@pytest.fixture(scope="module")
def entrenadas(serie, perturbada):
    """Por red: (prediccion normal, prediccion perturbada, dias que vio el escalado en la normal)."""
    vistos = []
    original = redes.escala
    redes.escala = lambda pasado: vistos.append(pasado.copy()) or original(pasado)
    try:
        resultado = {}
        for red, parametros in CONFIGS.items():
            normal = predictor(red, parametros, serie)(ORIGEN)
            escalado = vistos[-1]
            resultado[red] = (normal, predictor(red, parametros, perturbada)(ORIGEN), escalado)
    finally:
        redes.escala = original
    return resultado


@pytest.mark.parametrize("red", CONFIGS)
def test_perturbacion_posterior_al_corte(entrenadas, red):
    normal, alterada, _ = entrenadas[red]
    assert len(normal) == 6 and all(x > 0 for x in normal)
    assert np.allclose(normal, alterada, rtol=1e-3, atol=0)


@pytest.mark.parametrize("red", CONFIGS)
def test_escalado_solo_con_el_pasado(entrenadas, serie, red):
    _, _, escalado = entrenadas[red]
    assert np.array_equal(escalado, serie.montos[: serie.indice(CORTE) + 1])


def test_horizonte_directo(serie, monkeypatch):
    llamadas = []
    original = redes.predecir_dias
    monkeypatch.setattr(redes, "predecir_dias", lambda *a: llamadas.append(a) or original(*a))
    meses = predictor("lstm", CONFIGS["lstm"], serie)(ORIGEN)
    assert len(llamadas) == 1 and len(meses) == 6  # una pasada para los 6 meses
    dias = original("lstm", CONFIGS["lstm"], serie, CORTE)
    assert dias.shape == (DIAS_HORIZONTE,)
    # 2025-12-01 … 2026-05-31 = 182 dias: los dos ultimos de la salida no cuentan.
    assert sum(meses) == pytest.approx(dias[:182].sum())


def test_dos_entrenamientos_iguales(serie):
    a = predecir_dias("lstm", CONFIGS["lstm"], serie, CORTE)
    b = predecir_dias("lstm", CONFIGS["lstm"], serie, CORTE)
    assert np.array_equal(a, b)


def test_sin_muestras_falla_controlado(serie):
    corta = Serie(serie.inicio, serie.montos[:200])
    with pytest.raises(EntrenamientoFallido):
        predecir_dias("lstm", CONFIGS["lstm"], corta, date(2022, 6, 18))


def test_valores_no_finitos_fallan_controlado(serie):
    montos = serie.montos.copy()
    montos[100] = np.inf
    with pytest.raises(EntrenamientoFallido):
        predecir_dias("tcn", CONFIGS["tcn"], Serie(serie.inicio, montos), CORTE)
