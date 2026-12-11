"""Backtest de origen rodante (lineas base), metricas, direccion y ganador. Sin torch."""

from datetime import date

import pytest

from comun import ORIGEN, U, verdad_de
from ventas_ml.backtest import (
    HistoriaInsuficiente, backtest, direccion, estadistico, filas_sinteticas, ganador, historico, metricas,
    naive_estacional, origenes, rango,
)
from ventas_ml.serie import Serie, mes_de, texto


def test_ventana_con_u_2026_11(serie):
    orig = origenes(U, 12, 6)
    assert [texto(o) for o in (orig[0], orig[-1])] == ["2025-11", "2026-05"]
    verdad = verdad_de(serie)
    preds = backtest(naive_estacional(verdad), orig)
    assert sum(len(fila) for fila in preds.values()) == 42
    assert direccion(preds, verdad)["pares"] == 42
    hist = historico(filas_sinteticas(serie), U)
    assert (hist[0][0], hist[-1][0], len(hist)) == ("2023-12", "2026-11", 36)


def test_historia_corta(serie):
    corta = Serie(date(2024, 6, 1), serie.montos[serie.indice(date(2024, 6, 1)):])  # 2024-06 … 2026-11 = 30 meses
    with pytest.raises(HistoriaInsuficiente):
        historico(filas_sinteticas(corta), U)


def test_naive_estacional(serie):
    verdad = verdad_de(serie)
    prediccion = naive_estacional(verdad)(ORIGEN)
    assert prediccion[2] == verdad[mes_de(date(2025, 2, 1))]  # 2026-02 = h 3


def test_lineas_base_sin_fuga(serie, perturbada):
    orig = [ORIGEN]
    for normal, alterada in [
        (naive_estacional(verdad_de(serie)), naive_estacional(verdad_de(perturbada))),
        (estadistico(filas_sinteticas(serie)), estadistico(filas_sinteticas(perturbada))),
    ]:
        assert backtest(normal, orig) == backtest(alterada, orig)
    # La perturbacion si cambia la verdad posterior: el test no es trivial.
    assert verdad_de(serie)[ORIGEN + 1] != verdad_de(perturbada)[ORIGEN + 1]


def test_mae_rmse_mape():
    verdad = {1: 100, 2: 0, 3: 200}
    assert metricas({0: [110, 10, 180]}, verdad) == {"mae": 13, "rmse": 14, "mape": 10.00}


def test_todos_los_reales_en_cero():
    resultado = metricas({0: [5, 10]}, {1: 0, 2: 0})
    assert resultado["mape"] is None and resultado["mae"] == 8 and resultado["rmse"] == 8


def test_direccion_calculo():
    resultado = direccion({0: [115, 125, 120]}, {0: 100, 1: 120, 2: 110, 3: 130})
    assert resultado == {"precision": 0.50, "recall": 0.50, "f1": 0.50, "pares": 3}


def test_empate_cuenta_como_no_sube():
    # real(o+1) = real(o) y el modelo predice subida: falso positivo, no verdadero positivo.
    assert direccion({0: [101]}, {0: 100, 1: 100}) == {"precision": 0.0, "recall": None, "f1": None, "pares": 1}


def test_nunca_predice_subida():
    resultado = direccion({0: [90, 80]}, {0: 100, 1: 120, 2: 130})
    assert resultado["precision"] is None and resultado["f1"] is None and resultado["recall"] == 0.0


@pytest.mark.parametrize(("maes", "esperado"), [
    ({"naive_estacional": None, "estadistico": 1_000_000, "lstm": 995_000, "tcn": None}, "estadistico"),
    ({"naive_estacional": None, "estadistico": 1_000_000, "lstm": None, "tcn": 900_000}, "tcn"),
    ({"naive_estacional": None, "estadistico": None, "lstm": None, "tcn": None}, None),
])
def test_ganador(maes, esperado):
    assert ganador(maes) == esperado


@pytest.mark.parametrize(("estadistico_mae", "esperado"), [
    (909_000, "lstm"),  # diferencia = 1 % exacto del menor: no es "menor que el 1 %", gana la red
    (908_999, "estadistico"),  # un peso menos: dentro del 1 %, gana el mas simple
])
def test_desempate_en_el_borde_del_1_por_ciento(estadistico_mae, esperado):
    maes = {"naive_estacional": None, "estadistico": estadistico_mae, "lstm": 900_000, "tcn": None}
    assert ganador(maes) == esperado


def test_ganador_con_mae_cero():
    assert ganador({"naive_estacional": 0, "estadistico": 0, "lstm": 10, "tcn": None}) == "naive_estacional"


def test_ganador_igual_que_la_api():
    # Mismo caso en services/api/tests/test_comparacion_modelos.py::test_ganador: la API y el
    # documento de §8 aplican la misma regla con codigo propio.
    assert ganador({"naive_estacional": 1_009_000, "estadistico": None, "lstm": 1_005_000, "tcn": 1_000_000}) \
        == "naive_estacional"


def test_direccion_precision_y_recall_en_cero():
    # Predice una subida que no ocurre y no ve la que si: P = R = 0 y F1 = 0 (no null, §3.4).
    assert direccion({0: [90, 100]}, {0: 100, 1: 120, 2: 110}) == {
        "precision": 0.0, "recall": 0.0, "f1": 0.0, "pares": 2}


def test_rmse_y_f1_no_deciden():
    # lstm: menor MAE por > 1 %, mayor RMSE y menor F1. Solo el MAE entra en ganador().
    assert ganador({"naive_estacional": None, "estadistico": 1_000_000, "lstm": 980_000, "tcn": None}) == "lstm"
    assert ganador({"naive_estacional": None, "estadistico": 1_000_000, "lstm": 1_100_000, "tcn": None}) == "estadistico"


def test_rango_contiene_al_monto():
    meses = rango({0: [100, 100], 1: [100, 100]}, {1: 90, 2: 110, 3: 120}, [1000, 0], 10)
    assert meses[0]["mes"] == "0000-12"
    for m in meses:
        assert 0 <= m["monto_min"] <= m["monto"] <= m["monto_max"]
    assert meses[0]["monto_min"] < 1000 < meses[0]["monto_max"]
