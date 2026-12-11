from datetime import datetime

from fastapi import APIRouter, HTTPException, Request

from ..repositories import ventas
from ..schemas.reportes import ErrorReporte, ReporteVentas
from ..services import comparacion_modelos, reportes_ventas

router = APIRouter(prefix="/reportes", tags=["reportes"])

FALLOS = {
    "sin_sesion": (401, "Falta la sesion o vencio. Vuelve a iniciar sesion."),
    "sin_permiso": (403, "Los reportes son solo para el personal del estudio."),
    "datos_no_disponibles": (503, "No se pudieron leer las ventas. Intenta de nuevo en unos minutos."),
}


def ahora() -> datetime:
    """Separado para que los tests fijen el reloj."""
    return datetime.now(reportes_ventas.ZONA)


# def y no async def: las lecturas de Supabase son bloqueantes (http.client, plazo total 10 s)
# y FastAPI ejecuta las rutas def en su pool de hilos, sin bloquear el event loop.
# La cabecera se lee a mano y no como parametro: el manejador de RequestValidationError
# de main.py la convertiria en imagen_invalida (design.md 6).
@router.get(
    "/ventas",
    response_model=ReporteVentas,
    responses={estado: {"model": ErrorReporte} for estado, _ in FALLOS.values()},
)
def reporte_ventas(request: Request) -> ReporteVentas:
    """Ventas mensuales, pronostico de 6 meses, productos a reponer y comparacion de modelos.

    Solo personal (lo decide Supabase). La comparacion nunca produce 4xx/5xx: degrada.
    """
    momento = ahora()
    try:
        token = ventas.token_de(request.headers.get("authorization"))
        filas, productos, entrenamiento = ventas.leer(
            request.app.state.supabase_publico, token, *reportes_ventas.ventana(momento),
        )
    except ventas.FalloDatos as exc:
        estado, detalle = FALLOS[exc.codigo]
        raise HTTPException(estado, detail=ErrorReporte(codigo=exc.codigo, detalle=detalle).model_dump()) from None
    calculo = reportes_ventas.generar(filas, productos, momento)
    return ReporteVentas(**dict(calculo), comparacion=comparacion_modelos.comparar(calculo, entrenamiento))
