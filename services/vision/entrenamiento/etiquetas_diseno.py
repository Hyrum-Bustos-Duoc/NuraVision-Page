"""Valida el registro de etiquetas de diseno (`EtiquetaImagen`).

  python -m entrenamiento.etiquetas_diseno datasets/instagram_disenos/etiquetas.json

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
LOTES = ("muestra", "resto")
DISENOS = ("con_diseno", "sin_diseno")
ETIQUETADORES = ("claude", "usuario")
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
    # Solo el usuario decide que una foto se publica, tras mirar la copia final
    # (design.md, `publicable`). Una foto sin diseno no ilustra ninguna categoria.
    if r["publicable"] is True and not (
        r["apta"] is True and r["diseno"] == "con_diseno" and r["etiquetado_por"] == "usuario"
    ):
        errores.append("publicable exige apta, con_diseno y etiquetado_por usuario")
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
    registros = cargar(parser.parse_args().etiquetas)

    # Solo conteos: son los que pasan a la FICHA.
    aptas = [r for r in registros if r["apta"]]
    print(f"registros: {len(registros)}  aptas: {len(aptas)}  publicables: {sum(r['publicable'] for r in registros)}")
    print(f"no aptas por motivo: {dict(Counter(r['motivo_no_apta'] for r in registros if not r['apta'])) or 'ninguna'}")
    print(f"diseno: {dict(Counter(r['diseno'] for r in aptas))}")
    print(f"forma: {dict(Counter(r['forma'] for r in aptas).most_common())}")
    print(f"categorias: {dict(Counter(c for r in aptas for c in r['categorias']).most_common())}")
    print(f"bien_hecha: {dict(Counter(str(bien_hecha(r['calidad'])) for r in aptas))}")


if __name__ == "__main__":
    main()
