"""python -m ventas_ml --fuente sintetica|supabase (design.md §2 y §6.2).

Sin valor por defecto para --fuente: que nadie entrene con datos sinteticos
creyendo que son reales (design.md §7 D1).
"""

import argparse
import json
import platform
import subprocess
import sys
import time
from datetime import date, datetime
from pathlib import Path

import optuna
import torch

from . import fuente_supabase
from .backtest import HistoriaInsuficiente, filas_sinteticas, historico
from .corrida import ejecutar
from .puente_api import ZONA, FilaVenta, ventana
from .serie import SEMILLA, Serie, mes_de, sintetica, texto
from .tabla_conjunta import DOCUMENTO, generar_documento

MODULO = Path(__file__).resolve().parents[1]
SALIDAS = MODULO / "salidas"
CORTE_SINTETICO = mes_de(date(2026, 11, 1))


def _commit() -> str:
    """Commit corto; `+cambios` si el codigo que se ejecuta no es el del commit."""
    try:
        corto = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=MODULO, capture_output=True,
                               text=True, check=True).stdout.strip()
        sucio = subprocess.run(["git", "status", "--porcelain", "--", ".", "../api/app"], cwd=MODULO,
                               capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "commit desconocido"
    return corto + ("+cambios" if sucio else "")


def _guardar(artefacto: dict) -> Path:
    SALIDAS.mkdir(exist_ok=True)
    ruta = SALIDAS / f"entrenamiento-{artefacto['fuente']}-{datetime.now(ZONA):%Y%m%dT%H%M%S}.json"
    ruta.write_text(json.dumps(artefacto, ensure_ascii=False, indent=1), encoding="utf-8")
    return ruta


def _leer_supabase() -> tuple[fuente_supabase.Conexion, Serie, list[FilaVenta], int]:
    """Lanza SinCredenciales o FalloSupabase antes de entrenar nada.

    Corte = mes anterior al mes en curso de Chile: es el `ultimo_mes_cerrado`
    que usa la API (`ventana` es su misma funcion). Con otro corte la huella no
    coincidiria con la del panel y la API marcaria la fila `obsoleto`; el mes en
    curso no se usa porque esta a medias.
    """
    conexion = fuente_supabase.desde_entorno()
    if conexion.service_role is None:
        print("Aviso: sin SUPABASE_SERVICE_ROLE_KEY el resultado queda solo como JSON local.", file=sys.stderr)
    desde, hasta = ventana(datetime.now(ZONA))
    serie, filas = fuente_supabase.leer(conexion, desde, hasta)
    return conexion, serie, filas, mes_de(hasta)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m ventas_ml", description=__doc__)
    parser.add_argument("--fuente", required=True, choices=["supabase", "sintetica"])
    args = parser.parse_args(argv)

    inicio = time.monotonic()
    conexion = None
    if args.fuente == "supabase":
        try:
            conexion, serie, filas, corte = _leer_supabase()
        except fuente_supabase.SinCredenciales as error:
            print(f"{error}. No se entreno ni se escribio nada (ver README.md).", file=sys.stderr)
            return 2
        except fuente_supabase.FalloSupabase as error:
            print(f"No se pudo leer Supabase: {error}. No se entreno ni se escribio nada.", file=sys.stderr)
            return 3
    else:
        serie = sintetica()
        filas, corte = filas_sinteticas(serie), CORTE_SINTETICO

    try:
        if conexion is not None and (malos := fuente_supabase.descuadres(serie, historico(filas, corte))):
            print(f"ventas_diarias no cuadra con ventas_mensuales en {', '.join(malos)}: revisar que 0027 y "
                  "0028 tengan la misma definicion de venta. No se entreno ni se escribio nada.", file=sys.stderr)
            return 3
        resultados, serie_huella = ejecutar(serie, filas, corte)
    except HistoriaInsuficiente as error:
        print(f"{error}. No se escribio nada.", file=sys.stderr)
        return 1

    artefacto = {
        "entrenado_en": datetime.now(ZONA).isoformat(timespec="seconds"),
        "semilla": SEMILLA,
        "version": f"python {platform.python_version()}; torch {torch.__version__}; "
                   f"optuna {optuna.__version__}; {_commit()}",
        "corte": texto(corte),
        "serie_huella": serie_huella,
        "resultados": resultados,
        "fuente": args.fuente,
    }
    escribe_base = conexion is not None and conexion.service_role is not None
    insertado = False
    try:
        if escribe_base:
            fuente_supabase.insertar(conexion, artefacto)
            insertado = True
            print("fila nueva en entrenamientos_ventas")
    except fuente_supabase.FalloSupabase as error:
        print(f"La insercion en entrenamientos_ventas fallo: {error}", file=sys.stderr)
    finally:
        # En `finally`: ni un error inesperado al insertar pierde la corrida (design.md §6.2).
        if not insertado:
            print(f"artefacto: {_guardar(artefacto)}")
    # Despues de guardar el resultado: un fallo aqui no lo pierde. Con ventas
    # reales va a salidas/ (ignorada por git): DOCUMENTO esta versionado y no
    # debe quedar con cifras del salon en el repo.
    documento = DOCUMENTO if args.fuente == "sintetica" else SALIDAS / DOCUMENTO.name
    documento.parent.mkdir(exist_ok=True)
    documento.write_text(generar_documento(artefacto, len(serie.montos)), encoding="utf-8")
    print(f"documento: {documento}\nduracion: {time.monotonic() - inicio:.0f} s")
    return 4 if escribe_base and not insertado else 0


if __name__ == "__main__":
    sys.exit(main())
