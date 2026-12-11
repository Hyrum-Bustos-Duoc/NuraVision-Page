"""Calculo del reporte de ventas: mezcla real/sintetico, modelo y reposicion.

Referencia: openspec/changes/reportes-ventas-prediccion/design.md seccion 2.
Funciones puras, sin I/O ni reloj: el momento llega como argumento para que
los tests fijen el 2026-12-05 de Chile.

Los meses se manejan como entero `año * 12 + (mes - 1)`: restar meses es
restar enteros y no hay que pelear con fechas.
"""

import math
import statistics
from collections import defaultdict
from datetime import date, datetime
from zoneinfo import ZoneInfo

from ..schemas.reportes import (
    CalculoVentas, Fiabilidad, FilaVenta, IndiceMes, MesHistorico, MesPronostico, MotivoFiabilidad,
    ProductoAReponer, ProductoStock, VentaItem,
)

ZONA = ZoneInfo("America/Santiago")
# Fijo y no configurable (design.md 2.1).
PESO_SINTETICO = 0.3
MAX_MESES = 36
HORIZONTE = 6
MIN_PRONOSTICO = 6
MIN_ESTACIONALIDAD = 24
MIN_REAL = 24
MESES_ITEM = 12
Z_80 = 1.2816
# Ajuste alternado tendencia <-> estacionalidad. Una sola pasada (la clasica)
# sesga la recta con la estacionalidad multiplicativa y la spec exige < 1 % de
# error con una serie sin ruido; converge en pocas vueltas.
MAX_VUELTAS = 50
TOLERANCIA = 1e-12


def _mes(texto: str) -> int:
    año, mes = texto.split("-")
    return int(año) * 12 + int(mes) - 1


def _texto(mes: int) -> str:
    return f"{mes // 12:04d}-{mes % 12 + 1:02d}"


def _redondear(valor: float) -> int:
    # Mitad hacia arriba: round() de Python redondea al par (2,5 -> 2).
    return math.floor(valor + 0.5)


def ventana(ahora: datetime) -> tuple[date, date]:
    """Rango para ventas_mensuales: los 36 meses cerrados anteriores al mes en curso de Chile."""
    ultimo = ahora.year * 12 + ahora.month - 2
    primero = ultimo - MAX_MESES + 1
    siguiente = ultimo + 1
    fin = date.fromordinal(date(siguiente // 12, siguiente % 12 + 1, 1).toordinal() - 1)
    return date(primero // 12, primero % 12 + 1, 1), fin


def _recta(puntos: list[tuple[int, float]]) -> tuple[float, float]:
    """Minimos cuadrados: (a, b) de a + b * t."""
    if not puntos:
        return 0.0, 0.0
    if len(puntos) == 1:
        return puntos[0][1], 0.0
    media_t = statistics.fmean(t for t, _ in puntos)
    media_y = statistics.fmean(y for _, y in puntos)
    var = sum((t - media_t) ** 2 for t, _ in puntos)
    b = sum((t - media_t) * (y - media_y) for t, y in puntos) / var
    return media_y - b * media_t, b


def _ajustar(serie: list[int], inicio: int) -> tuple[float, float, list[float], float]:
    """(a, b, indices por mes calendario 0..11, sigma) de la descomposicion multiplicativa."""
    n = len(serie)
    calendario = [(inicio + t) % 12 for t in range(n)]
    indices = [1.0] * 12
    a = b = 0.0
    for _ in range(MAX_VUELTAS if n >= MIN_ESTACIONALIDAD else 1):
        # Un mes calendario con indice 0 (nunca vende) no informa de la tendencia.
        a, b = _recta([(t, y / indices[calendario[t]]) for t, y in enumerate(serie) if indices[calendario[t]] > 0])
        if n < MIN_ESTACIONALIDAD:
            break
        cocientes: dict[int, list[float]] = defaultdict(list)
        for t, y in enumerate(serie):
            tendencia = a + b * t
            if tendencia > 0:
                cocientes[calendario[t]].append(y / tendencia)
        brutos = [statistics.fmean(cocientes[m]) if cocientes[m] else 1.0 for m in range(12)]
        promedio = statistics.fmean(brutos)
        if promedio <= 0:
            break  # serie toda en 0: no hay estacionalidad que medir
        nuevos = [x / promedio for x in brutos]
        cambio = max(abs(x - y) for x, y in zip(nuevos, indices))
        indices = nuevos
        if cambio < TOLERANCIA:
            break
    residuos = []
    for t, y in enumerate(serie):
        ajuste = (a + b * t) * indices[calendario[t]]
        if ajuste > 0:
            residuos.append(y / ajuste - 1)
    sigma = statistics.pstdev(residuos) if len(residuos) >= 2 else 0.0
    return a, b, indices, sigma


def generar(filas: list[FilaVenta], productos: list[ProductoStock], ahora: datetime) -> CalculoVentas:
    actual = ahora.year * 12 + ahora.month - 1
    ultimo = actual - 1
    # Revalidacion: una fila fuera de la ventana pedida no es del contrato y se ignora.
    filas = [f for f in filas if ultimo - MAX_MESES < _mes(f.mes) <= ultimo]

    real: dict[int, int] = defaultdict(int)
    sintetico: dict[int, int] = defaultdict(int)
    # Por item: clave -> mes -> [unidades_real, unidades_sint, monto_real, monto_sint]
    por_clave: dict[tuple, dict[int, list[int]]] = defaultdict(lambda: defaultdict(lambda: [0, 0, 0, 0]))
    nombres: dict[tuple, str] = {}
    for f in filas:
        m = _mes(f.mes)
        (sintetico if f.sintetico else real)[m] += f.monto
        # Un producto borrado (item_id null) se identifica por el nombre copiado en el pedido.
        clave = (f.tipo, f.item_id, f.nombre if f.item_id is None else None)
        nombres[clave] = f.nombre
        acumulado = por_clave[clave][m]
        acumulado[1 if f.sintetico else 0] += f.unidades
        acumulado[3 if f.sintetico else 2] += f.monto

    # Por filas y no por monto: una venta real de $0 (regalo, descuento total) tambien es historia real.
    primer_real = min((_mes(f.mes) for f in filas if not f.sintetico), default=None)
    con_sintetico = {_mes(f.mes) for f in filas if f.sintetico}

    def mezcla(m: int, valor_real: float, valor_sint: float) -> float:
        # design.md 2.1: antes de la primera venta real solo hay sintetico; en el
        # solapamiento, un 0 real es evidencia y tira hacia abajo.
        if primer_real is None or m < primer_real:
            return valor_sint
        if m in con_sintetico:
            return (valor_real + PESO_SINTETICO * valor_sint) / (1 + PESO_SINTETICO)
        return valor_real

    inicio = min((_mes(f.mes) for f in filas), default=actual)
    meses = list(range(inicio, ultimo + 1))
    historico = [
        MesHistorico(mes=_texto(m), monto_real=real[m], monto_sintetico=sintetico[m],
                     monto_modelo=_redondear(mezcla(m, real[m], sintetico[m])))
        for m in meses
    ]
    serie = [h.monto_modelo for h in historico]
    a, b, indices, sigma = _ajustar(serie, inicio)

    pronostico = []
    if len(serie) >= MIN_PRONOSTICO:
        for h in range(1, HORIZONTE + 1):
            monto = max(0.0, a + b * (len(serie) - 1 + h)) * indices[(ultimo + h) % 12]
            ancho = Z_80 * sigma * math.sqrt(h)
            pronostico.append(MesPronostico(
                mes=_texto(ultimo + h), monto=_redondear(monto),
                monto_min=_redondear(max(0.0, monto * (1 - ancho))), monto_max=_redondear(monto * (1 + ancho)),
            ))

    mejores, peores = [], []
    if len(serie) >= MIN_ESTACIONALIDAD:
        # Se ordena por el valor ya redondeado: el empate que ve la pantalla se resuelve por mes ascendente.
        lista = [IndiceMes(mes=m + 1, indice=round(indices[m], 2)) for m in range(12)]
        mejores = sorted(lista, key=lambda x: (-x.indice, x.mes))[:3]
        peores = sorted(lista, key=lambda x: (x.indice, x.mes))[:3]

    meses_item = meses[-MESES_ITEM:]
    por_item = []
    for clave, por_mes in por_clave.items():
        unidades = sum(_redondear(mezcla(m, por_mes[m][0], por_mes[m][1])) for m in meses_item if m in por_mes)
        monto = sum(_redondear(mezcla(m, por_mes[m][2], por_mes[m][3])) for m in meses_item if m in por_mes)
        if unidades or monto:
            por_item.append(VentaItem(tipo=clave[0], item_id=clave[1], nombre=nombres[clave], unidades=unidades, monto=monto))
    por_item.sort(key=lambda x: (-x.monto, x.nombre))

    a_reponer = []
    for p in productos:
        por_mes = por_clave.get(("producto", p.id, None), {})
        # Promedio sobre los meses de historia dentro de los ultimos 12, no siempre /12:
        # con 4 meses de historia, dividir por 12 subestimaria la demanda a un tercio.
        total = sum(mezcla(m, por_mes[m][0], por_mes[m][1]) for m in meses_item if m in por_mes)
        promedio = total / len(meses_item) if meses_item else 0.0
        # round(.., 6) antes del ceil: que 10 * 1.0 calculado en float como 10,0000000001 no pida 11.
        demanda = math.ceil(round(promedio * indices[actual % 12], 6))
        if p.stock < demanda:
            a_reponer.append(ProductoAReponer(producto_id=p.id, nombre=p.nombre, stock=p.stock,
                                              demanda_prevista=demanda, faltante=demanda - p.stock))
    a_reponer.sort(key=lambda x: (-x.faltante, x.nombre))

    meses_reales = ultimo - primer_real + 1 if primer_real is not None else 0
    candidatos: list[tuple[MotivoFiabilidad, bool]] = [
        ("historia_insuficiente", len(serie) < MIN_PRONOSTICO),
        ("sin_estacionalidad", len(serie) < MIN_ESTACIONALIDAD),
        ("historia_real_corta", meses_reales < MIN_REAL),
        ("usa_datos_sinteticos", bool(con_sintetico)),
    ]
    motivos = [motivo for motivo, aplica in candidatos if aplica]

    return CalculoVentas(
        generado_en=ahora.isoformat(timespec="seconds"),
        ultimo_mes_cerrado=_texto(ultimo),
        fiabilidad=Fiabilidad(nivel="baja" if motivos else "normal", motivos=motivos,
                              meses_reales=meses_reales, meses_sinteticos=len(con_sintetico)),
        historico=historico,
        pronostico=pronostico,
        mejores_meses=mejores,
        peores_meses=peores,
        por_item=por_item,
        a_reponer=a_reponer,
    )
