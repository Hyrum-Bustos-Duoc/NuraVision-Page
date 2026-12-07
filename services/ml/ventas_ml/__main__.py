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

from .backtest import HistoriaInsuficiente, filas_sinteticas
from .corrida import ejecutar
from .puente_api import ZONA
from .serie import SEMILLA, mes_de, sintetica, texto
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m ventas_ml", description=__doc__)
    parser.add_argument("--fuente", required=True, choices=["supabase", "sintetica"])
    args = parser.parse_args(argv)

    if args.fuente == "supabase":
        print("--fuente supabase todavia no esta implementada (tarea 3.8, espera a la base). "
              "No se entreno ni se escribio nada.", file=sys.stderr)
        return 2

    inicio = time.monotonic()
    serie = sintetica()
    try:
        resultados, serie_huella = ejecutar(serie, filas_sinteticas(serie), CORTE_SINTETICO)
    except HistoriaInsuficiente as error:
        print(f"{error}. No se escribio nada.", file=sys.stderr)
        return 1

    artefacto = {
        "entrenado_en": datetime.now(ZONA).isoformat(timespec="seconds"),
        "semilla": SEMILLA,
        "version": f"python {platform.python_version()}; torch {torch.__version__}; "
                   f"optuna {optuna.__version__}; {_commit()}",
        "corte": texto(CORTE_SINTETICO),
        "serie_huella": serie_huella,
        "resultados": resultados,
        "fuente": args.fuente,
    }
    SALIDAS.mkdir(exist_ok=True)
    ruta = SALIDAS / f"entrenamiento-{args.fuente}-{datetime.now(ZONA):%Y%m%dT%H%M%S}.json"
    ruta.write_text(json.dumps(artefacto, ensure_ascii=False, indent=1), encoding="utf-8")
    DOCUMENTO.parent.mkdir(exist_ok=True)
    DOCUMENTO.write_text(generar_documento(artefacto, len(serie.montos)), encoding="utf-8")
    print(f"artefacto: {ruta}\ndocumento: {DOCUMENTO}\nduracion: {time.monotonic() - inicio:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
