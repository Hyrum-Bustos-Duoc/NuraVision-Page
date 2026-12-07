"""Documento con la tabla conjunta ventas + CNN de salud (design.md §8).

Las cifras del CNN no se vuelven a medir: se copian de services/vision/docs/
con el archivo y la seccion de donde salen, y un test comprueba que cada una
aparece literalmente alli. No se cita ninguna cifra de las columnas de test
de experimentos-cabeza.md, que ese documento declara no oficiales.

Por eso se cita la exactitud de val de la ficha de forma y no la de test
(0.553): ese mismo texto aparece como F1 de test no oficial en
experimentos-cabeza.md (`sin_parada_60`) y el documento no podria
distinguirlos.
"""

from pathlib import Path

from .backtest import MODELOS, ganador

DOCS_VISION = "services/vision/docs"
DOCUMENTO = Path(__file__).resolve().parents[1] / "docs" / "tabla-conjunta.md"

# (modelo, metrica, valor literal, archivo en DOCS_VISION, seccion `## …`)
CIFRAS_SALUD = [
    ("estado_clinico 0.1.0 (referencia)", "F1 macro OOF, CV 5 pliegues (279 fotos)", "0,66513",
     "parrilla-cabezal.md", "Montaje"),
    ("estado_clinico 0.1.0 (referencia)", "log loss OOF", "1,05775", "parrilla-cabezal.md", "Montaje"),
    ("estado_clinico 0.1.0 (referencia)", "F1 macro OOF medio, 3 semillas de confirmacion", "0,6277",
     "parrilla-cabezal.md", "Confirmacion (pareada, semillas nuevas)"),
    ("forma de unas (MobileNetV3Small)", "exactitud en val (n = 347)", "0.522",
     "modelo-forma.md", "Resultados en val (n = 347)"),
    ("forma de unas (MobileNetV3Small)", "F1 macro en val (n = 347)", "0.392",
     "modelo-forma.md", "Resultados en val (n = 347)"),
    ("forma de unas (MobileNetV3Small)", "F1 macro en test (n = 347, una lectura)", "0.369",
     "modelo-forma.md", "Resultados en test (n = 347, una lectura)"),
]

# (aviso literal, archivo). Se citan tal cual los adjunta la fuente.
AVISOS_SALUD = [
    ("Senal orientativa para consultar con un profesional. No es un diagnostico medico.",
     "parrilla-cabezal.md"),
    ("Metricas OOF sobre recortes web de una sola una (Kaggle `arthitaya/nail-dataset`, licencia «Unknown»): "
     "no dicen como se comporta el modelo con fotos de celular.", "parrilla-cabezal.md"),
    ("Observación estética orientativa. No es un diagnóstico médico.", "modelo-forma.md"),
    ("Las métricas **no condicionan la instalación** (U.6: se instala siempre) y **no miden fotos de clientas**.",
     "modelo-forma.md"),
    ("**⚠ La precisión a 0.60 en val es 0.678 < 0.80.**", "modelo-forma.md"),
]

# No se cita el F1 de test 0,678 de estado_clinico: sale de la FICHA del modelo,
# que no es una de las fuentes que fija design.md §8 (decision revisable, 2026-12-07).

AVISO_SINTETICO = (
    "**Aviso: datos sinteticos.** La serie se genero con nivel x estacionalidad semanal x "
    "estacionalidad anual x ruido, casi la misma forma que ajusta el modelo estadistico. Que un "
    "modelo gane aqui demuestra que el metodo de comparacion funciona, no como rinde con ventas reales: "
    "cualquier modelo pudo aprender la fórmula que generó los datos; el orden de esta tabla no anticipa "
    "el orden con datos reales. Ninguna cifra de esta sección proviene de ventas reales del salón."
)

AVISO_NO_REPRODUCIBLE = (
    "**Version no reproducible:** la corrida se hizo con cambios sin commitear, así que el commit citado no "
    "contiene el código ejecutado. Para regenerarla, con `git status --porcelain -- services/ml "
    "services/api/app` vacío: `cd services/ml && .venv/bin/python -m ventas_ml --fuente sintetica`."
)

NOMBRES = {"naive_estacional": "Naive estacional", "estadistico": "Estadistico (API)",
           "lstm": "LSTM", "tcn": "TCN"}


def _clp(valor: int | None) -> str:
    # Miles con espacio y no con punto: "$180.534" contiene "0.534", que es una
    # cifra de test no oficial de experimentos-cabeza.md, y una busqueda literal
    # no podria distinguirlas.
    return "—" if valor is None else "$" + f"{valor:,}".replace(",", " ")


def _num(valor: float | None) -> str:
    return "—" if valor is None else f"{valor:.2f}"


def generar_documento(artefacto: dict, dias: int) -> str:
    resultados = artefacto["resultados"]
    modelos = {m["id"]: m for m in resultados["modelos"]}
    elegido = ganador({m: modelos[m]["mae"] for m in MODELOS})
    lineas = [
        "# Tabla conjunta: pronostico de ventas y CNN de salud",
        "",
        "Generado por `python -m ventas_ml` desde el artefacto de una corrida "
        "(design.md §8 de `openspec/changes/reportes-ventas-modelos-comparados`). No editar a mano.",
        "",
        "**Las dos tareas no son comparables.** Ventas es regresión de una serie temporal (MAE, RMSE en pesos; "
        "MAPE en %). Su precisión, recall y F1 son **binarios**, de la clase «el mes siguiente sube», sobre 42 "
        "pares mes a mes que se solapan entre orígenes. El CNN es clasificación de imágenes y su F1 es **macro "
        "multiclase** sobre fotos. Comparten nombre, no definición: un F1 de ventas y uno del CNN no se pueden "
        "poner lado a lado. Distintos datos, métricas y tipo de salida: este documento no declara a una mejor "
        "que la otra.",
        "",
        "## Ventas (regresion de series)",
        "",
        f"- Fuente: `{artefacto['fuente']}`. Corte: `{artefacto['corte']}`. Semilla: `{artefacto['semilla']}`.",
        f"- Entrenado en: `{artefacto['entrenado_en']}`. Version: `{artefacto['version']}`.",
        f"- Dias de historia diaria: {dias}. Backtest: 7 origenes x 6 meses = 42 pares.",
        "",
    ]
    if artefacto["version"].endswith("+cambios"):
        lineas += [AVISO_NO_REPRODUCIBLE, ""]
    if artefacto["fuente"] == "sintetica":
        lineas += [AVISO_SINTETICO, ""]
    lineas += [
        "| Modelo | MAE (rige) | RMSE | MAPE % | Precision sube | Recall sube | F1 sube |",
        "|---|---|---|---|---|---|---|",
    ]
    for m in MODELOS:
        d = modelos[m]["direccion"] or {}
        lineas.append(f"| {NOMBRES[m]} | {_clp(modelos[m]['mae'])} | {_clp(modelos[m]['rmse'])} | "
                      f"{_num(modelos[m]['mape'])} | {_num(d.get('precision'))} | {_num(d.get('recall'))} | "
                      f"{_num(d.get('f1'))} |")
    lineas += [
        "",
        f"**Ganador por MAE** (desempate del 1 % a favor del mas simple): "
        f"{NOMBRES[elegido] if elegido else 'sin comparacion (ningun modelo con MAE)'}. "
        "RMSE, MAPE y F1 son informativos y no deciden.",
        "",
    ]
    for red in ("lstm", "tcn"):
        busqueda = resultados["busqueda"][red]
        if busqueda["elegido"] is None:
            lineas.append(f"- {NOMBRES[red]}: ningun intento valido en la busqueda.")
            continue
        intento = busqueda["intentos"][busqueda["elegido"]]
        lineas.append(f"- {NOMBRES[red]}: intento {intento['n']} de {len(busqueda['intentos'])}, "
                      f"mae_interno {_clp(intento['mae_interno'])}, parametros `{intento['parametros']}`.")
    lineas += [
        "",
        "## Salud (clasificacion de imagenes)",
        "",
        "Cifras ya documentadas; no se volvieron a medir. Cada una indica su archivo y seccion en "
        f"`{DOCS_VISION}/`. Las columnas de test de `experimentos-cabeza.md` no se citan: ese documento "
        "las declara no oficiales.",
        "",
    ]
    for aviso, archivo in AVISOS_SALUD:
        lineas += [f"> {aviso} (`{archivo}`)", ""]
    lineas += ["| Modelo | Metrica | Valor | Fuente |", "|---|---|---|---|"]
    lineas += [f"| {modelo} | {metrica} | {valor} | `{archivo}`, «{seccion}» |"
               for modelo, metrica, valor, archivo, seccion in CIFRAS_SALUD]
    return "\n".join(lineas) + "\n"
