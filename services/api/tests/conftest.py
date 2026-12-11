import pytest

from app.repositories import ventas


@pytest.fixture(autouse=True)
def tabla_de_entrenamientos_vacia(monkeypatch):
    """La tercera lectura de /reportes/ventas (entrenamientos_ventas) responde sin filas y sin red.

    Los tests de reportes-ventas-prediccion simulan Supabase con dos respuestas
    y cuentan exactamente dos peticiones; la comparacion de modelos añade una
    tercera (reportes-ventas-modelos-comparados, design.md 5). Asi esos tests
    siguen probando lo que probaban sin cambiarlos. test_comparacion_modelos.py
    redefine este fixture para usar la lectura real.
    """
    monkeypatch.setattr(ventas, "leer_entrenamiento", lambda *_: "sin_resultados")
