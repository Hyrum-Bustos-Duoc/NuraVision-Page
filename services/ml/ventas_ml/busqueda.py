"""Busqueda aleatoria de hiperparametros con Optuna (design.md §4.2).

Evalua cada intento con la mecanica del backtest desplazada 12 meses atras
(origenes U−24 … U−18): ningun dato posterior al ultimo dia de U−12 entra,
ni para entrenar (los origenes acaban en U−18) ni como verdad (hasta U−12).

Optuna solo sortea los parametros (ask/tell): el muestreo aleatorio no
depende de los resultados, y el registro de intentos y la eleccion son
propios para que coincidan con el contrato de design.md 1.2.
"""

import optuna

from .backtest import backtest, metricas, origenes
from .redes import EntrenamientoFallido, predictor
from .serie import SEMILLA, Serie, texto, ultimo_dia

INTENTOS = 20
DESDE, HASTA = 24, 18

optuna.logging.set_verbosity(optuna.logging.WARNING)


def _sortear(red: str, intento: optuna.Trial) -> dict:
    if red == "lstm":
        return {
            "capas": intento.suggest_categorical("capas", [1, 2]),
            "neuronas": intento.suggest_categorical("neuronas", [16, 32, 64]),
            "dropout": intento.suggest_float("dropout", 0.0, 0.3),
            "lr": intento.suggest_float("lr", 1e-4, 1e-2, log=True),
            "ventana_dias": intento.suggest_categorical("ventana_dias", [28, 56, 91]),
        }
    # Optuna solo admite escalares como opcion categorica; la lista se rearma aqui.
    dilataciones = intento.suggest_categorical("dilataciones", ["1,2,4,8", "1,2,4,8,16"])
    return {
        "kernel": intento.suggest_categorical("kernel", [2, 3, 5]),
        "dilataciones": [int(x) for x in dilataciones.split(",")],
        "canales": intento.suggest_categorical("canales", [16, 32, 64]),
        "dropout": intento.suggest_float("dropout", 0.0, 0.3),
        "lr": intento.suggest_float("lr", 1e-4, 1e-2, log=True),
    }


def ventana(ultimo: int) -> dict:
    return {"primer_origen": texto(ultimo - DESDE), "ultimo_origen": texto(ultimo - HASTA),
            "ultimo_dia": ultimo_dia(ultimo - 12).isoformat()}


def elegir(intentos: list[dict]) -> int | None:
    """El `ok` de menor mae_interno; empate, el de menor n."""
    ok = [i for i in intentos if i["estado"] == "ok"]
    return min(ok, key=lambda i: (i["mae_interno"], i["n"]))["n"] if ok else None


def buscar(red: str, serie: Serie, verdad: dict[int, int], ultimo: int, informar=print) -> dict:
    estudio = optuna.create_study(sampler=optuna.samplers.RandomSampler(seed=SEMILLA))
    orig = origenes(ultimo, DESDE, HASTA)
    intentos = []
    for n in range(INTENTOS):
        intento = estudio.ask()
        parametros = _sortear(red, intento)
        try:
            mae = metricas(backtest(predictor(red, parametros, serie), orig), verdad)["mae"]
        except EntrenamientoFallido as error:
            estudio.tell(intento, state=optuna.trial.TrialState.FAIL)
            intentos.append({"n": n, "estado": "fallido", "mae_interno": None, "parametros": parametros})
            informar(f"  {red} intento {n}: fallido ({error})")
            continue
        estudio.tell(intento, mae)
        intentos.append({"n": n, "estado": "ok", "mae_interno": mae, "parametros": parametros})
        informar(f"  {red} intento {n}: mae_interno {mae:,}")
    return {"elegido": elegir(intentos), "intentos": intentos}
