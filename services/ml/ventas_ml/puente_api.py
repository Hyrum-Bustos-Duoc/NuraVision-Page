"""Unico punto de services/ml/ que importa codigo de la API (design.md §7 D4).

El `estadistico` y `historico[].monto_modelo` salen de la misma funcion que
sirve GET /reportes/ventas, no de una copia: si alguien ajusta el modelo de
la API, el backtest mide el modelo nuevo (y hay que reentrenar).

El paquete de la API se llama `app`; por eso en services/ml/ no puede haber
ningun paquete con ese nombre. pytest.ini anade ../api al path para los
tests; aqui se anade para `python -m ventas_ml`, que no pasa por pytest.
"""

import sys
from pathlib import Path

_API = Path(__file__).resolve().parents[2] / "api"
if str(_API) not in sys.path:
    sys.path.append(str(_API))

from app.schemas.reportes import FilaVenta  # noqa: E402
from app.services.reportes_ventas import MAX_MESES, PESO_SINTETICO, ZONA, generar, ventana  # noqa: E402

__all__ = ["FilaVenta", "MAX_MESES", "PESO_SINTETICO", "ZONA", "generar", "ventana"]
