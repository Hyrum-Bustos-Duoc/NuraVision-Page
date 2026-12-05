from typing import get_args

from fastapi import APIRouter, HTTPException, Request

from ..schemas.recomendaciones import RecomendacionesDiseno
from ..services import recomendaciones
from ..vision.esquemas import ErrorApi, Forma

router = APIRouter(prefix="/recomendaciones", tags=["recomendaciones"])

FORMAS = get_args(Forma)


# def y no async def: la firma de fotos es una peticion bloqueante (http.client, plazo total 3 s) y
# FastAPI ejecuta las rutas def en su pool de hilos, sin bloquear el event loop.
@router.get("/diseno", response_model=RecomendacionesDiseno, responses={400: {"model": ErrorApi}})
def diseno(request: Request, forma: str | None = None) -> RecomendacionesDiseno:
    """Categorias de diseno frecuentes para una forma de una, con fotos de ejemplo firmadas.

    Solo lee `forma`; cualquier otro parametro se ignora.
    """
    # Se valida a mano y no declarando `forma: Forma`: FastAPI lanzaria
    # RequestValidationError y el manejador global de main.py lo convierte en
    # imagen_invalida. FastAPI se queda con el ultimo valor repetido; aqui un
    # parametro repetido es invalido aunque los valores coincidan.
    if len(request.query_params.getlist("forma")) > 1 or (forma is not None and forma not in FORMAS):
        detalle = f"forma debe aparecer una sola vez y ser una de: {', '.join(FORMAS)}."
        raise HTTPException(400, detail=ErrorApi(codigo="forma_invalida", detalle=detalle).model_dump())
    return recomendaciones.responder(request.app.state.reglas_diseno, forma, request.app.state.storage_fotos)
