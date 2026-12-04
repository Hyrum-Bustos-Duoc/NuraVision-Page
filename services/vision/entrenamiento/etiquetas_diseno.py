"""Valida el registro de etiquetas de diseno (`EtiquetaImagen`) e incorpora lotes.

  python -m entrenamiento.etiquetas_diseno datasets/instagram_disenos/etiquetas.json
  python -m entrenamiento.etiquetas_diseno datasets/instagram_disenos/etiquetas.json \
      --incorporar LOTE_A.json --lote a [--retirar SHA256 ...]

Contrato en openspec/changes/recomendaciones-diseno-unas/design.md («Registro
de etiqueta»). El archivo es una lista JSON con un registro por imagen y se
versiona, asi que el validador rechaza cualquier campo fuera del shape: un
`archivo`, un `usuario` o una `nota` podrian llevar el nombre de la captura o
el username de un tercero. Los errores dan la posicion del registro, nunca su
contenido.
"""

import argparse
import json
import re
from collections import Counter
from pathlib import Path

from .config import cargar_config, tarea

# Forma ya existe: son las clases de la tarea `forma` de config.toml.
FORMAS = tuple(tarea(cargar_config(), "forma")["clases"])
FORMAS_ETIQUETA = FORMAS + ("otra_forma", "no_determinable")
CATEGORIAS = (
    "color_solido", "francesa", "degradado", "glitter",
    "cromado", "arte_a_mano", "pedreria_3d", "otro",
)
MOTIVOS_NO_APTA = ("sin_unas_visibles", "collage", "no_es_foto_de_unas", "duplicada")
# "a" y "b" en vez del antiguo "resto": la FICHA da conteos por lote y deben
# salir de contar este campo (design.md, `lote`, 2026-12-04).
LOTES = ("muestra", "a", "b")
# Lote que traian los archivos del PR #59; solo lo acepta `convertir`.
LOTE_ANTIGUO = "resto"
DISENOS = ("con_diseno", "sin_diseno")
# Unico valor (dueno, 2026-12-03): revisar o corregir no lo cambia; quien
# reviso que queda en la FICHA, no en el registro.
ETIQUETADORES = ("claude",)
# Version de las definiciones de design.md con la que se etiqueta. Es el unico
# valor valido: un registro con otra fecha se etiqueto con definiciones que ya
# no rigen (spec etiquetado-disenos, «Criterios antiguos»).
CRITERIOS = "2026-12-01"
CRITERIOS_CALIDAD = ("esmalte_parejo", "cuticula_limpia", "bordes_limpios", "forma_simetrica")
CAMPOS = frozenset({
    "sha256", "lote", "apta", "motivo_no_apta", "forma", "diseno", "categorias",
    "calidad", "publicable", "etiquetado_por", "criterios",
})
MAX_CATEGORIAS = 3
_SHA256 = re.compile(r"[0-9a-f]{64}")


def bien_hecha(calidad: dict) -> bool | None:
    """No se guarda en el registro: guardado podria contradecir a los criterios."""
    valores = [calidad[c] for c in CRITERIOS_CALIDAD]
    if False in valores:
        return False
    return True if all(v is True for v in valores) else None


def _es_bool(v) -> bool:
    # `type(...) is bool` y no isinstance: en Python True == 1 y un 1 pasaria.
    return type(v) is bool


def _errores_registro(r) -> list[str]:
    if not isinstance(r, dict):
        return ["no es un objeto"]
    errores = []
    if set(r) != CAMPOS:
        # Solo los nombres de campo: el valor de un campo extra puede ser un username.
        errores.append(f"campos sobrantes {sorted(set(r) - CAMPOS)}, faltantes {sorted(CAMPOS - set(r))}")
        return errores
    if not isinstance(r["sha256"], str) or not _SHA256.fullmatch(r["sha256"]):
        errores.append("sha256 debe ser 64 hex en minusculas")
    if r["lote"] not in LOTES:
        errores.append(f"lote fuera de {LOTES}")
    if r["etiquetado_por"] not in ETIQUETADORES:
        errores.append(f"etiquetado_por fuera de {ETIQUETADORES}")
    if r["criterios"] != CRITERIOS:
        errores.append(f"criterios debe ser {CRITERIOS!r}")
    if not _es_bool(r["publicable"]):
        errores.append("publicable debe ser booleano")
    if not _es_bool(r["apta"]):
        errores.append("apta debe ser booleano")
        return errores
    if r["apta"]:
        errores += _errores_apta(r)
    else:
        if r["motivo_no_apta"] not in MOTIVOS_NO_APTA:
            errores.append(f"no apta: motivo_no_apta fuera de {MOTIVOS_NO_APTA}")
        if r["forma"] is not None or r["diseno"] is not None or r["calidad"] is not None:
            errores.append("no apta: forma, diseno y calidad deben ser null")
        if r["categorias"] != []:
            errores.append("no apta: categorias debe ser []")
    # Desde el 2026-12-03 `publicable` es una exclusion: true por defecto en
    # toda apta, false para retirar una foto. Regla unica: solo exige apta.
    # Una apta sin_diseno publicable es valida: no sale en ninguna lista `fotos`
    # porque no tiene categorias.
    if r["publicable"] is True and r["apta"] is not True:
        errores.append("publicable exige apta")
    return errores


def _errores_apta(r: dict) -> list[str]:
    errores = []
    if r["motivo_no_apta"] is not None:
        errores.append("apta: motivo_no_apta debe ser null")
    if r["forma"] not in FORMAS_ETIQUETA:
        errores.append(f"apta: forma fuera de {FORMAS_ETIQUETA}")
    cats = r["categorias"]
    if r["diseno"] == "con_diseno":
        if (
            not isinstance(cats, list)
            or not 1 <= len(cats) <= MAX_CATEGORIAS
            or len(set(map(str, cats))) != len(cats)
            or any(c not in CATEGORIAS for c in cats)
        ):
            errores.append(f"con_diseno: categorias debe tener 1 a {MAX_CATEGORIAS} de {CATEGORIAS}, sin repetir")
    elif r["diseno"] == "sin_diseno":
        if cats != []:
            errores.append("sin_diseno: categorias debe ser []")
    else:
        errores.append(f"apta: diseno fuera de {DISENOS}")
    calidad = r["calidad"]
    if not isinstance(calidad, dict) or set(calidad) != set(CRITERIOS_CALIDAD):
        errores.append(f"apta: calidad debe tener exactamente {CRITERIOS_CALIDAD}")
    elif any(v is not None and not _es_bool(v) for v in calidad.values()):
        errores.append("calidad: cada criterio debe ser booleano o null")
    elif r["diseno"] == "sin_diseno" and calidad["esmalte_parejo"] is not None:
        errores.append("sin_diseno: calidad.esmalte_parejo debe ser null")
    return errores


def validar(registros) -> None:
    """Rechaza el archivo entero si algun registro falla o un sha256 se repite."""
    if not isinstance(registros, list):
        raise ValueError("el archivo debe ser una lista JSON de registros")
    if not registros:
        # Una lista vacia pasaria todas las reglas y la agregacion daria reglas vacias.
        raise ValueError("el archivo no tiene registros")
    errores = [f"registro {i}: {e}" for i, r in enumerate(registros) for e in _errores_registro(r)]
    vistos = Counter(r["sha256"] for r in registros if isinstance(r, dict) and isinstance(r.get("sha256"), str))
    repetidos = sum(n - 1 for n in vistos.values() if n > 1)
    if repetidos:
        errores.append(f"{repetidos} sha256 repetido(s)")
    if errores:
        raise ValueError("etiquetas invalidas:\n" + "\n".join(errores))


def convertir(registros: list[dict], lote: str, retiradas=frozenset()) -> list[dict]:
    """Registros del formato del PR #59 al del 2026-12-03, sin tocar la entrada.

    El campo `lote` toma el valor pedido, `etiquetado_por` pasa a "claude" y
    `publicable` a «apta y no retirada». Idempotente con las mismas `retiradas`. Un registro que ya
    trae otro lote de LOTES hace fallar todo: convertir el archivo equivocado
    reetiquetaria A como B sin aviso.
    """
    if lote not in LOTES:
        raise ValueError(f"lote fuera de {LOTES}")
    if not all(isinstance(r, dict) for r in registros):
        raise ValueError("el lote tiene elementos que no son objetos")
    ajenos = sum(1 for r in registros if r.get("lote") not in (lote, LOTE_ANTIGUO))
    if ajenos:
        raise ValueError(f"{ajenos} registro(s) traen un lote distinto de {lote!r} o {LOTE_ANTIGUO!r}")
    return [
        {**r, "lote": lote, "etiquetado_por": "claude",
         "publicable": r.get("apta") is True and r.get("sha256") not in retiradas}
        for r in registros
    ]


def incorporar(versionado: list[dict], nuevos: list[dict], lote: str, retiradas=frozenset()) -> tuple[list[dict], dict]:
    """Agrega al archivo versionado los registros convertidos de un lote.

    Un sha256 que ya esta en el versionado no se toca: ahi puede haber una
    retirada o una correccion hecha a mano, y volver a convertir la perderia.
    Por eso incorporar dos veces el mismo lote no cambia nada. Un registro que
    no valida se deja fuera y se cuenta por motivo (design.md, contingencia: el
    validador nunca se relaja para que un lote pase).
    """
    presentes = {r["sha256"] for r in versionado}
    agregados: dict[str, dict] = {}
    ya_estaban = 0
    fuera: Counter = Counter()
    for r in convertir(nuevos, lote, retiradas):
        errores = _errores_registro(r)
        if errores:
            fuera[errores[0]] += 1
        elif r["sha256"] in presentes:
            ya_estaban += 1
        elif r["sha256"] in agregados:
            fuera["sha256 repetido dentro del lote"] += 1
        else:
            agregados[r["sha256"]] = r
    resultado = versionado + [agregados[k] for k in sorted(agregados)]
    validar(resultado)
    return resultado, {"incorporados": len(agregados), "ya_estaban": ya_estaban, "fuera": dict(fuera)}


def conteo_aptas(registros: list[dict], clases) -> dict[str, int]:
    """Imagenes aptas por forma, para cada clase pedida (0 si no hay)."""
    n = Counter(r["forma"] for r in registros if r["apta"])
    return {c: n[c] for c in clases}


def clases_raras(conteos: dict[str, int], umbral: int) -> dict[str, int]:
    """Clases con menos aptas que `umbral` ([tareas.forma].umbral_clase_rara).

    Unica regla de exclusion, para el entrenamiento de forma y la agregacion de
    reglas: no nombra ninguna forma, asi una clase rara entra sola cuando los
    datos llegan al umbral. El validador no la aplica: las etiquetas son el
    dato, la exclusion es una decision de modelado.
    """
    return {c: n for c, n in conteos.items() if n < umbral}


def escribir(ruta: Path, registros: list[dict]) -> None:
    """Un registro por linea: cada correccion a mano es un diff de una linea."""
    lineas = ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in registros)
    ruta.write_text(f"[\n{lineas}\n]\n")


def _sin_claves_repetidas(pares: list[tuple]) -> dict:
    # json.loads se queda con el ultimo valor de una clave repetida sin avisar:
    # un `"forma"` duplicado esconderia la etiqueta que se reviso. La clave no
    # se muestra por la misma razon que los campos extra.
    if len({k for k, _ in pares}) != len(pares):
        raise ValueError("etiquetas invalidas: un objeto JSON repite una clave")
    return dict(pares)


def cargar(ruta: Path) -> list[dict]:
    registros = json.loads(ruta.read_text(), object_pairs_hook=_sin_claves_repetidas)
    validar(registros)
    return registros


def main() -> None:
    parser = argparse.ArgumentParser(prog="entrenamiento.etiquetas_diseno")
    parser.add_argument("etiquetas", type=Path, help="archivo JSON de registros EtiquetaImagen")
    parser.add_argument("--incorporar", type=Path, help="archivo de un lote a agregar al de etiquetas")
    parser.add_argument("--lote", choices=LOTES, help="lote del archivo a incorporar")
    parser.add_argument("--retirar", nargs="*", default=[], help="sha256 del lote que no se publican")
    args = parser.parse_args()
    if (args.incorporar is None) != (args.lote is None):
        parser.error("--incorporar y --lote van juntos")

    registros = cargar(args.etiquetas)
    if args.incorporar:
        nuevos = json.loads(args.incorporar.read_text(), object_pairs_hook=_sin_claves_repetidas)
        if not isinstance(nuevos, list):
            raise ValueError("el lote debe ser una lista JSON de registros")
        # Un sha256 mal copiado en --retirar dejaria publicable la foto que se
        # queria retirar, sin aviso.
        desconocidas = set(args.retirar) - {r.get("sha256") for r in nuevos if isinstance(r, dict)}
        if desconocidas:
            parser.error(f"{len(desconocidas)} sha256 de --retirar no estan en el lote")
        registros, resumen = incorporar(registros, nuevos, args.lote, frozenset(args.retirar))
        escribir(args.etiquetas, registros)
        print(f"lote {args.lote}: {resumen['incorporados']} incorporados, {resumen['ya_estaban']} ya estaban, "
              f"{sum(resumen['fuera'].values())} fuera")
        for motivo, n in sorted(resumen["fuera"].items()):
            print(f"  fuera por «{motivo}»: {n}")

    # Solo conteos: son los que pasan a la FICHA.
    aptas = [r for r in registros if r["apta"]]
    print(f"registros: {len(registros)}  aptas: {len(aptas)}  publicables: {sum(r['publicable'] for r in registros)}")
    print(f"por lote: {dict(Counter(r['lote'] for r in registros))}")
    print(f"aptas no publicables (retiradas): {sum(not r['publicable'] for r in aptas)}")
    print(f"no aptas por motivo: {dict(Counter(r['motivo_no_apta'] for r in registros if not r['apta'])) or 'ninguna'}")
    print(f"diseno: {dict(Counter(r['diseno'] for r in aptas))}")
    print(f"forma: {dict(Counter(r['forma'] for r in aptas).most_common())}")
    print(f"categorias: {dict(Counter(c for r in aptas for c in r['categorias']).most_common())}")
    print(f"bien_hecha: {dict(Counter(str(bien_hecha(r['calidad'])) for r in aptas))}")


if __name__ == "__main__":
    main()
