"""Arquitecturas LSTM y TCN de horizonte directo (design.md §4 y §4.1).

Aqui solo viven las redes y su calendario. El entrenamiento esta en `redes.py`.

El calendario del horizonte entra por la cabeza: para cada dia futuro, el
estado del codificador se concatena con su dia de semana, su mes y su
posicion. Asi el calendario del horizonte se conoce de antemano sin que el
modelo tenga que inferirlo.
"""

from datetime import date, timedelta

import numpy as np
import torch
from torch import nn

DIAS_HORIZONTE = 184  # maximo de dias de 6 meses seguidos
CALENDARIO = 7 + 12


def _calendario(desde: date, n: int) -> np.ndarray:
    """(n, 19): dia de semana y mes en one-hot de los n dias desde `desde`."""
    cal = np.zeros((n, CALENDARIO), dtype=np.float32)
    for i in range(n):
        d = desde + timedelta(days=i)
        cal[i, d.weekday()] = 1
        cal[i, 7 + d.month - 1] = 1
    return cal


class _Cabeza(nn.Module):
    def __init__(self, entrada: int):
        super().__init__()
        self.red = nn.Sequential(nn.Linear(entrada + CALENDARIO + 1, 32), nn.ReLU(), nn.Linear(32, 1))
        self.register_buffer("posicion", torch.linspace(0, 1, DIAS_HORIZONTE).view(1, -1, 1))

    def forward(self, estado: torch.Tensor, cal_futuro: torch.Tensor) -> torch.Tensor:
        lote = estado.shape[0]
        x = torch.cat([estado.unsqueeze(1).expand(-1, DIAS_HORIZONTE, -1), cal_futuro,
                       self.posicion.expand(lote, -1, -1)], dim=2)
        return self.red(x).squeeze(2)


class Lstm(nn.Module):
    def __init__(self, capas: int, neuronas: int, dropout: float):
        super().__init__()
        # nn.LSTM solo aplica dropout entre capas; con 1 capa se aplica a la salida.
        self.lstm = nn.LSTM(1 + CALENDARIO, neuronas, num_layers=capas, batch_first=True,
                            dropout=dropout if capas > 1 else 0.0)
        self.dropout = nn.Dropout(dropout)
        self.cabeza = _Cabeza(neuronas)

    def forward(self, x: torch.Tensor, cal_futuro: torch.Tensor) -> torch.Tensor:
        salida, _ = self.lstm(x)
        return self.cabeza(self.dropout(salida[:, -1]), cal_futuro)


class _BloqueCausal(nn.Module):
    def __init__(self, entrada: int, canales: int, kernel: int, dilatacion: int, dropout: float):
        super().__init__()
        self.relleno = (kernel - 1) * dilatacion  # solo a la izquierda: causal
        self.conv = nn.Conv1d(entrada, canales, kernel, dilation=dilatacion)
        self.dropout = nn.Dropout(dropout)
        self.atajo = nn.Conv1d(entrada, canales, 1) if entrada != canales else nn.Identity()

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        y = self.conv(nn.functional.pad(x, (self.relleno, 0)))
        return torch.relu(self.dropout(torch.relu(y)) + self.atajo(x))


class Tcn(nn.Module):
    def __init__(self, kernel: int, dilataciones: list[int], canales: int, dropout: float):
        super().__init__()
        bloques, entrada = [], 1 + CALENDARIO
        for d in dilataciones:
            bloques.append(_BloqueCausal(entrada, canales, kernel, d, dropout))
            entrada = canales
        self.bloques = nn.Sequential(*bloques)
        self.cabeza = _Cabeza(canales)

    def forward(self, x: torch.Tensor, cal_futuro: torch.Tensor) -> torch.Tensor:
        salida = self.bloques(x.transpose(1, 2))  # (lote, canales, dias)
        return self.cabeza(salida[:, :, -1], cal_futuro)


def construir(red: str, parametros: dict) -> nn.Module:
    if red == "lstm":
        return Lstm(parametros["capas"], parametros["neuronas"], parametros["dropout"])
    return Tcn(parametros["kernel"], parametros["dilataciones"], parametros["canales"], parametros["dropout"])
