"""Fixtures de sesion: la serie sintetica y su version perturbada despues del corte."""

import pytest

from comun import CORTE, perturbar
from ventas_ml.serie import Serie, sintetica


@pytest.fixture(scope="session")
def serie() -> Serie:
    return sintetica()


@pytest.fixture(scope="session")
def perturbada(serie) -> Serie:
    return perturbar(serie, CORTE)
