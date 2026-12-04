"""Regla de seleccion de recomendaciones de diseno y carga del artefacto de reglas.

Las reglas son un archivo versionado con el codigo (Q1 = a de design.md), no una
tabla: no hay consulta a Postgres ni datos de ninguna persona.
"""

import logging
from pathlib import Path

from pydantic import ValidationError

from ..schemas.recomendaciones import FotoDiseno, RecomendacionesDiseno, RecomendacionPublica, ReglasDiseno
from ..vision.esquemas import Forma
from . import firma_fotos

log = logging.getLogger(__name__)


def cargar_reglas(ruta: Path) -> ReglasDiseno | None:
    """Se llama una vez al arrancar. Sin reglas validas toda peticion valida responde sin_datos."""
    try:
        return ReglasDiseno.model_validate_json(ruta.read_bytes())
    except OSError as exc:
        log.warning("Sin reglas de diseno en %s (%s): las recomendaciones saldran sin_datos", ruta, type(exc).__name__)
    except ValidationError as exc:
        # Tambien JSON ilegible o no UTF-8: model_validate_json lo informa como ValidationError.
        log.warning("Reglas de diseno invalidas en %s, no se carga ninguna: %s", ruta, exc)
    return None


def responder(
    reglas: ReglasDiseno | None, forma: Forma | None, storage: firma_fotos.Storage | None
) -> RecomendacionesDiseno:
    sin_datos = RecomendacionesDiseno(
        estado="sin_datos", base=None, motivo_general=None, forma=forma, recomendaciones=[],
        version_reglas=reglas.version if reglas else None,
    )
    if reglas is None:
        return sin_datos
    if forma is not None and reglas.por_forma[forma].recomendaciones:
        base, motivo, lista = "forma", None, reglas.por_forma[forma].recomendaciones
    elif reglas.general:
        base, motivo, lista = "general", "sin_forma" if forma is None else "pocos_datos_forma", reglas.general
    else:
        return sin_datos

    # ListaRecomendaciones ya rechaza una foto repetida dentro de la lista.
    urls = firma_fotos.firmar(storage, [s for r in lista for s in r.fotos])
    recomendaciones = [
        RecomendacionPublica(
            **r.model_dump(exclude={"fotos"}),
            **reglas.categorias[r.categoria].model_dump(),
            fotos=[FotoDiseno(sha256=s, url=urls[s]) for s in r.fotos if s in urls],
        )
        for r in lista
    ]
    return RecomendacionesDiseno(
        estado="ok", base=base, motivo_general=motivo, forma=forma,
        recomendaciones=recomendaciones, version_reglas=reglas.version,
    )
