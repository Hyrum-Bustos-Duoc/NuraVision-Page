"""Serie diaria de --fuente supabase: huecos en 0, mezcla por dia (design.md §2.1) y cuadre con el mes.

La parte HTTP y la CLI estan en test_cli.py.
"""

from datetime import date, timedelta

import pytest

from ventas_ml.backtest import historico
from ventas_ml.fuente_supabase import FalloSupabase, FilaDia, descuadres, serie_diaria
from ventas_ml.puente_api import FilaVenta
from ventas_ml.serie import mes_de


def _mes(mes: str, sintetico: bool, monto: int) -> FilaVenta:
    return FilaVenta(mes=mes, tipo="servicio", item_id=1, nombre="x", sintetico=sintetico, unidades=1, monto=monto)


def _dia(dia: str, sintetico: bool, monto: int) -> FilaDia:
    return FilaDia.model_validate_json(f'{{"dia": "{dia}", "sintetico": {str(sintetico).lower()}, "monto": {monto}}}')


def test_huecos_valen_cero_y_la_serie_cubre_todo_el_rango():
    dias = [_dia("2026-11-02", True, 100), _dia("2026-11-05", True, 400)]
    serie = serie_diaria(dias, [_mes("2026-11", True, 500)], date(2026, 11, 1), date(2026, 11, 30))
    assert serie.inicio == date(2026, 11, 1) and len(serie.montos) == 30
    assert list(serie.montos[:6]) == [0, 100, 0, 0, 400, 0] and serie.montos[6:].sum() == 0


def test_respuesta_vacia_es_serie_de_ceros():
    serie = serie_diaria([], [], date(2026, 10, 1), date(2026, 11, 30))
    assert len(serie.montos) == 61 and serie.montos.sum() == 0


def test_dia_fuera_del_rango_pedido():
    with pytest.raises(FalloSupabase):
        serie_diaria([_dia("2026-12-01", False, 1)], [], date(2026, 11, 1), date(2026, 11, 30))


def test_mezcla_por_dia_segun_el_mes():
    # 2026-09: antes de la primera venta real -> solo sintetico.
    # 2026-10: solapamiento -> (real + 0,3 sint) / 1,3.  2026-11: solo real.
    filas = [_mes("2026-09", True, 1300), _mes("2026-10", True, 1300), _mes("2026-10", False, 1000),
             _mes("2026-11", False, 700)]
    dias = [_dia("2026-09-10", True, 1300), _dia("2026-10-03", False, 1000), _dia("2026-10-03", True, 1300),
            _dia("2026-11-20", False, 700), _dia("2026-11-21", True, 999)]  # sintetico sin fila mensual: no cuenta
    serie = serie_diaria(dias, filas, date(2026, 9, 1), date(2026, 11, 30))
    por_dia = {d: serie.montos[serie.indice(date.fromisoformat(d))] for d in ("2026-09-10", "2026-10-03", "2026-11-20", "2026-11-21")}
    assert por_dia == pytest.approx({"2026-09-10": 1300, "2026-10-03": (1000 + 0.3 * 1300) / 1.3,
                                     "2026-11-20": 700, "2026-11-21": 0})


def test_mezcla_diaria_cuadra_con_monto_modelo_de_la_api():
    # Spec «Mezcla diaria cuadra con el mes»: 36 meses, reales desde el mes 20, montos repartidos en
    # varios dias con decimales al mezclar. La verdad es la logica de la API (historico).
    desde, hasta = date(2023, 12, 1), date(2026, 11, 30)
    filas, dias = [], []
    for i in range(36):
        m = mes_de(desde) + i
        mes = f"{m // 12}-{m % 12 + 1:02d}"
        partes_sint = [333_331, 120_007, 46_661]
        filas.append(_mes(mes, True, sum(partes_sint)))
        dias += [_dia(f"{mes}-{d:02d}", True, v) for d, v in zip((3, 14, 27), partes_sint)]
        if i >= 20:
            partes_real = [210_001, 99_999]
            filas.append(_mes(mes, False, sum(partes_real)))
            dias += [_dia(f"{mes}-{d:02d}", False, v) for d, v in zip((5, 14), partes_real)]
    serie = serie_diaria(dias, filas, desde, hasta)
    hist = historico(filas, mes_de(hasta))
    assert descuadres(serie, hist) == []
    # Mas estricto que la spec (1 peso por dia): aqui solo hay redondeo del mes.
    totales: dict[int, float] = {}
    for i, monto in enumerate(serie.montos):
        m = mes_de(desde + timedelta(days=i))
        totales[m] = totales.get(m, 0.0) + monto
    for mes, monto_modelo in hist:
        assert abs(totales[int(mes[:4]) * 12 + int(mes[5:]) - 1] - monto_modelo) <= 1


def test_descuadre_detectado():
    desde, hasta = date(2023, 12, 1), date(2026, 11, 30)
    filas = [_mes(f"{m // 12}-{m % 12 + 1:02d}", True, 1000) for m in range(mes_de(desde), mes_de(hasta) + 1)]
    dias = [_dia(f"{f.mes}-01", True, 1000) for f in filas]
    dias[0] = _dia("2023-12-01", True, 1032)  # diciembre tiene 31 dias: 32 pesos de diferencia es demasiado
    assert descuadres(serie_diaria(dias, filas, desde, hasta), historico(filas, mes_de(hasta))) == ["2023-12"]


@pytest.mark.parametrize("crudo", ['{"dia": "2026-11-01", "sintetico": true, "monto": -1}',
                                   '{"dia": "2026-11-01", "sintetico": "true", "monto": 1}',
                                   '{"dia": "2026-11-01", "sintetico": true, "monto": 1.5}',
                                   '{"dia": "01-11-2026", "sintetico": true, "monto": 1}'])
def test_fila_dia_fuera_de_contrato(crudo):
    with pytest.raises(ValueError):
        FilaDia.model_validate_json(crudo)
