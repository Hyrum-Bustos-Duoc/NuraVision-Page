"""Busqueda de hiperparametros sin tocar el backtest, y artefacto con una red sin intentos validos.

El entrenamiento se sustituye por un doble que registra que dias y que meses de
verdad se le piden: la busqueda real tarda decenas de minutos. Que la red en si
no mira mas alla de su corte lo prueban test_redes.py (perturbacion) y la
corrida real.
"""

from datetime import date

import numpy as np
import pytest

from comun import U, perturbar, verdad_de
from ventas_ml import busqueda, corrida, redes
from ventas_ml.backtest import MODELOS, filas_sinteticas, origenes
from ventas_ml.busqueda import buscar, elegir, ventana
from ventas_ml.redes import EntrenamientoFallido
from ventas_ml.serie import ultimo_dia

ULTIMO_DIA_BUSQUEDA = date(2025, 11, 30)


class VerdadVigilada(dict):
    def __init__(self, *args):
        super().__init__(*args)
        self.leidos = set()

    def __getitem__(self, clave):
        self.leidos.add(clave)
        return super().__getitem__(clave)


def doble(cortes: list, falla=lambda parametros: False):
    """predecir_dias falso: anota el corte y devuelve un valor que depende de los datos vistos."""
    def predecir_dias(red, parametros, serie, corte):
        cortes.append(corte)
        if falla(parametros):
            raise EntrenamientoFallido("forzado")
        return np.full(redes.DIAS_HORIZONTE, serie.hasta(corte)[-30:].mean())
    return predecir_dias


def test_ventana_de_busqueda():
    assert ventana(U) == {"primer_origen": "2024-11", "ultimo_origen": "2025-05", "ultimo_dia": "2025-11-30"}


@pytest.mark.parametrize("red", ["lstm", "tcn"])
def test_busqueda_no_ve_el_tramo_de_medicion(serie, monkeypatch, red):
    cortes = []
    monkeypatch.setattr(redes, "predecir_dias", doble(cortes))
    verdad = VerdadVigilada(verdad_de(serie))
    resultado = buscar(red, serie, verdad, U, informar=lambda _: None)
    assert max(cortes) <= ULTIMO_DIA_BUSQUEDA and max(verdad.leidos) <= U - 12

    perturbada = perturbar(serie, ULTIMO_DIA_BUSQUEDA)
    alterada = buscar(red, perturbada, verdad_de(perturbada), U, informar=lambda _: None)
    assert alterada == resultado


def test_cada_intento_entrena_solo_hasta_su_origen_interno(serie, monkeypatch):
    # El test anterior acota los cortes a 2025-11-30; este exige el ultimo dia de cada
    # origen interno (2024-11 … 2025-05), que es lo que impide que un origen vea su propio horizonte.
    cortes = []
    monkeypatch.setattr(redes, "predecir_dias", doble(cortes))
    buscar("lstm", serie, verdad_de(serie), U, informar=lambda _: None)
    esperados = [ultimo_dia(o) for o in origenes(U, busqueda.DESDE, busqueda.HASTA)]
    assert esperados[0] == date(2024, 11, 30) and esperados[-1] == date(2025, 5, 31)
    assert cortes == esperados * busqueda.INTENTOS


@pytest.mark.parametrize("red", ["lstm", "tcn"])
def test_intentos_registrados_y_dentro_del_espacio(serie, monkeypatch, red):
    # 1 de cada 3 intentos falla segun el dropout sorteado: hay fallidos y ok mezclados.
    monkeypatch.setattr(redes, "predecir_dias", doble([], falla=lambda p: p["dropout"] < 0.1))
    resultado = buscar(red, serie, verdad_de(serie), U, informar=lambda _: None)
    intentos = resultado["intentos"]
    assert [i["n"] for i in intentos] == list(range(20))
    fallidos = [i for i in intentos if i["estado"] == "fallido"]
    assert fallidos and all(i["mae_interno"] is None for i in fallidos)
    assert intentos[resultado["elegido"]]["estado"] == "ok"
    for i in intentos:
        p = i["parametros"]
        assert 0.0 <= p["dropout"] <= 0.3 and 1e-4 <= p["lr"] <= 1e-2
        if red == "lstm":
            assert p["capas"] in (1, 2) and p["neuronas"] in (16, 32, 64) and p["ventana_dias"] in (28, 56, 91)
        else:
            assert p["kernel"] in (2, 3, 5) and p["dilataciones"] in ([1, 2, 4, 8], [1, 2, 4, 8, 16])
            assert p["canales"] in (16, 32, 64)


def test_eleccion_con_empate():
    intentos = [{"n": n, "estado": "ok", "mae_interno": 500 if n in (4, 9) else 900} for n in range(20)]
    intentos[2] = {"n": 2, "estado": "fallido", "mae_interno": None}
    assert elegir(intentos) == 4


def test_ningun_intento_valido(serie, monkeypatch):
    monkeypatch.setattr(redes, "predecir_dias", doble([], falla=lambda p: "kernel" in p))
    resultados, _ = corrida.ejecutar(serie, filas_sinteticas(serie), U, informar=lambda _: None)
    assert resultados["busqueda"]["tcn"]["elegido"] is None
    assert len(resultados["busqueda"]["tcn"]["intentos"]) == busqueda.INTENTOS
    modelos = {m["id"]: m for m in resultados["modelos"]}
    assert [m["id"] for m in resultados["modelos"]] == list(MODELOS)
    assert modelos["tcn"] == {"id": "tcn", "mae": None, "rmse": None, "mape": None, "direccion": None,
                              "pronostico": []}
    for id_modelo in ("naive_estacional", "estadistico", "lstm"):
        assert modelos[id_modelo]["mae"] is not None and modelos[id_modelo]["direccion"]["pares"] == 42
    assert "pronostico" not in modelos["estadistico"]
    assert len(modelos["lstm"]["pronostico"]) == 6 and modelos["lstm"]["pronostico"][0]["mes"] == "2026-12"


def test_red_elegida_que_falla_al_reentrenar(serie, monkeypatch):
    # Pasa la busqueda (cortes <= 2025-05) y falla en el backtest (cortes posteriores).
    def predecir_dias(red, parametros, s, corte):
        if corte > date(2025, 5, 31):
            raise EntrenamientoFallido("forzado")
        return np.full(redes.DIAS_HORIZONTE, 1.0)
    monkeypatch.setattr(redes, "predecir_dias", predecir_dias)
    resultados, _ = corrida.ejecutar(serie, filas_sinteticas(serie), U, informar=lambda _: None)
    modelos = {m["id"]: m for m in resultados["modelos"]}
    assert modelos["lstm"]["mae"] is None and modelos["lstm"]["pronostico"] == []
    assert modelos["naive_estacional"]["mae"] is not None


def test_error_generico_de_torch_no_tumba_la_corrida(serie, monkeypatch):
    # Un RuntimeError de torch (memoria, NaN, op no soportada) a mitad de una corrida de
    # ~1h46m: los intentos afectados quedan `fallido` y la red elegida que revienta al
    # reentrenar queda en null, en vez de perder todo sin JSON.
    def predecir_dias(red, parametros, s, corte):
        if red == "lstm" and (parametros["dropout"] < 0.1 or corte > date(2025, 5, 31)):
            raise RuntimeError("DefaultCPUAllocator: can't allocate memory\nmas detalle")
        return np.full(redes.DIAS_HORIZONTE, s.hasta(corte)[-30:].mean())
    monkeypatch.setattr(redes, "predecir_dias", predecir_dias)
    mensajes = []
    resultados, _ = corrida.ejecutar(serie, filas_sinteticas(serie), U, informar=mensajes.append)
    estados = {i["estado"] for i in resultados["busqueda"]["lstm"]["intentos"]}
    assert estados == {"ok", "fallido"}
    modelos = {m["id"]: m for m in resultados["modelos"]}
    assert modelos["lstm"]["mae"] is None and modelos["lstm"]["pronostico"] == []
    assert modelos["tcn"]["mae"] is not None
    assert any("RuntimeError: DefaultCPUAllocator" in m and "mas detalle" not in m for m in mensajes)


def test_error_que_no_es_de_torch_sigue_subiendo(serie, monkeypatch):
    # Un error de programacion no se disfraza de intento fallido.
    def predecir_dias(*a):
        raise KeyError("bug")
    monkeypatch.setattr(redes, "predecir_dias", predecir_dias)
    with pytest.raises(KeyError):
        buscar("lstm", serie, verdad_de(serie), U, informar=lambda _: None)
