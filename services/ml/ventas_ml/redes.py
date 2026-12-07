"""Entrenamiento de LSTM y TCN de horizonte directo sobre la serie diaria (design.md §4 y §4.1).

Cada muestra: `ventana` dias de entrada (monto escalado + dia de semana + mes)
y como objetivo los 184 dias siguientes. Una pasada da los 184 y se suman los
que caen en cada mes. Ninguna prediccion vuelve a entrar como entrada (no es
recursivo). Las arquitecturas estan en `modelos.py`.
"""

import math
from datetime import date, timedelta

import numpy as np
import torch
from torch import nn

from .backtest import HORIZONTE
from .modelos import DIAS_HORIZONTE, _calendario, construir
from .serie import SEMILLA, Serie, mes_de, ultimo_dia

VENTANA_TCN = 91
LOTE = 32
MAX_EPOCAS = 200
PACIENCIA = 10
FRACCION_VALIDACION = 0.1

torch.use_deterministic_algorithms(True)


class EntrenamientoFallido(Exception):
    pass


def escala(pasado: np.ndarray) -> tuple[float, float]:
    """(media, desviacion) solo con los dias que la red puede ver. Expuesta para el test de no fuga."""
    media, desv = float(pasado.mean()), float(pasado.std())
    return media, desv if desv > 0 else 1.0


def predecir_dias(red: str, parametros: dict, serie: Serie, corte: date) -> np.ndarray:
    """Entrena con los dias <= corte y devuelve los 184 dias siguientes en CLP (>= 0)."""
    pasado = serie.hasta(corte)
    ventana = parametros["ventana_dias"] if red == "lstm" else VENTANA_TCN
    n_muestras = len(pasado) - ventana - DIAS_HORIZONTE + 1
    n_validacion = math.ceil(n_muestras * FRACCION_VALIDACION)
    if n_muestras - n_validacion < 1:
        raise EntrenamientoFallido(f"{n_muestras} muestras con ventana {ventana}: no alcanza para entrenar")

    media, desv = escala(pasado)
    escalado = torch.tensor((pasado - media) / desv, dtype=torch.float32)
    cal = torch.from_numpy(_calendario(serie.inicio, len(pasado) + DIAS_HORIZONTE))
    entrada = torch.cat([escalado.unsqueeze(1), cal[: len(pasado)]], dim=1)

    # Muestra i: entrada dias i … i+ventana−1, objetivo los 184 siguientes, todos <= corte.
    x = entrada.unfold(0, ventana, 1)[:n_muestras].transpose(1, 2)
    y = escalado[ventana:].unfold(0, DIAS_HORIZONTE, 1)[:n_muestras]
    c = cal[ventana:].unfold(0, DIAS_HORIZONTE, 1)[:n_muestras].transpose(1, 2)
    corte_val = n_muestras - n_validacion  # orden temporal: las ultimas validan

    torch.manual_seed(SEMILLA)
    modelo = construir(red, parametros)  # pesos iniciales con la semilla recien fijada
    optimizador = torch.optim.Adam(modelo.parameters(), lr=parametros["lr"])
    perdida = nn.MSELoss()
    azar = torch.Generator().manual_seed(SEMILLA)
    mejor, mejor_estado, sin_mejora = math.inf, None, 0
    for _ in range(MAX_EPOCAS):
        modelo.train()
        for lote in torch.randperm(corte_val, generator=azar).split(LOTE):
            optimizador.zero_grad()
            valor = perdida(modelo(x[lote], c[lote]), y[lote])
            if not torch.isfinite(valor):
                raise EntrenamientoFallido("perdida no finita")
            valor.backward()
            optimizador.step()
        modelo.eval()
        with torch.no_grad():
            val = perdida(modelo(x[corte_val:], c[corte_val:]), y[corte_val:]).item()
        if not math.isfinite(val):
            raise EntrenamientoFallido("perdida de validacion no finita")
        if val < mejor:
            mejor, sin_mejora = val, 0
            mejor_estado = {k: v.clone() for k, v in modelo.state_dict().items()}
        else:
            sin_mejora += 1
            if sin_mejora >= PACIENCIA:
                break
    modelo.load_state_dict(mejor_estado)

    modelo.eval()
    with torch.no_grad():
        salida = modelo(entrada[-ventana:].unsqueeze(0), cal[len(pasado):].unsqueeze(0))[0].numpy()
    dias = salida.astype(np.float64) * desv + media
    if not np.all(np.isfinite(dias)):
        raise EntrenamientoFallido("prediccion no finita")
    return np.maximum(dias, 0.0)


def predictor(red: str, parametros: dict, serie: Serie):
    """Predictor de backtest.py: suma por mes los dias previstos de `o+1 … o+6`."""
    def predecir(o: int) -> list[float]:
        corte = ultimo_dia(o)
        try:
            dias = predecir_dias(red, parametros, serie, corte)
        except RuntimeError as error:
            # torch avisa de sus fallos con RuntimeError (memoria, forma, NaN, op no
            # soportada). Aqui se convierten en el fallo controlado de design.md §4.1:
            # busqueda marca el intento `fallido` y corrida deja la red en null, en vez
            # de perder una corrida de ~1h46m sin JSON. Es el unico paso por el que
            # entra torch, asi que basta con este punto. Lo demas (un error de
            # programacion) sigue subiendo: taparlo daria una corrida "bien" con
            # todas las redes en null.
            primera_linea = (str(error).splitlines() or [""])[0][:200]
            raise EntrenamientoFallido(f"{type(error).__name__}: {primera_linea}") from error
        totales = [0.0] * HORIZONTE
        for i, monto in enumerate(dias):
            h = mes_de(corte + timedelta(days=i + 1)) - o
            if h > HORIZONTE:
                break
            totales[h - 1] += float(monto)
        return totales
    return predecir
