"""Agrega las etiquetas de diseno en el artefacto de reglas (`ReglasDiseno`).

  python -m entrenamiento.reglas_diseno datasets/instagram_disenos/etiquetas.json \
      [--salida RUTA]   # por defecto services/api/app/vision/reglas_diseno.json

Contrato y estadistica en openspec/changes/recomendaciones-diseno-unas/design.md
(«Artefacto de reglas» y «Seleccion de fotos»). La salida va bajo
services/api/app/ porque es lo unico que copia el Dockerfile de Render.

Mismo archivo de etiquetas y mismo umbral => mismos bytes: nada depende del
reloj, los conteos son exactos y el orden de cada lista esta fijado. Solo se
imprimen conteos y categorias, nunca un sha256.
"""

import argparse
import hashlib
import json
from collections import Counter
from fractions import Fraction
from pathlib import Path

from .config import RAIZ_REPO, cargar_config, tarea
from .etiquetas_diseno import _SHA256, FORMAS, bien_hecha, cargar, clases_raras, conteo_aptas

RUTA_REGLAS = RAIZ_REPO / "services/api/app/vision/reglas_diseno.json"
# Valores fijos de design.md (decision 4): cambiarlos es un diff revisado de la spec.
MAX_RECOMENDACIONES = 3
SOPORTE_MINIMO = 5
DATOS_SUFICIENTES = 20
MAX_FOTOS = 6

# Las 7 recomendables (`otro` nunca se recomienda), en el orden en que se
# escriben. Se muestran a la clienta tal cual: llevan tildes. Las revisa el
# dueno en U.4.
TEXTOS = {
    "color_solido": ("Color sólido", "Un solo tono de esmalte por uña, sin decoración. Incluye los nude y un color distinto en cada uña."),
    "francesa": ("Francesa", "Punta en un color distinto del de la base: la clásica blanca, la de color y la micro francesa."),
    "degradado": ("Degradado", "Transición suave entre colores, como el ombré o el baby boomer."),
    "glitter": ("Glitter", "Purpurina o brillo en partículas, en toda la uña o solo en una parte."),
    "cromado": ("Cromado", "Acabado espejo, metálico, perlado o aurora."),
    "arte_a_mano": ("Arte a mano", "Dibujos, líneas, flores, patrones, marmolado o animal print, incluidas las calcomanías."),
    "pedreria_3d": ("Pedrería y 3D", "Strass, piedras, relieve o apliques sobre la uña."),
}


def _orden_foto(r: dict) -> tuple[int, str]:
    # bien_hecha true, despues null, despues false; dentro, sha256 ascendente.
    return ({True: 0, None: 1, False: 2}[bien_hecha(r["calidad"])], r["sha256"])


def _recomendaciones(grupo: list[dict], frec_general: dict[str, Fraction]) -> list[dict]:
    """Ranking y fotos de una lista (una forma, o `general` con todo el grupo)."""
    n_total = len(grupo)
    if n_total < DATOS_SUFICIENTES:
        return []
    n = Counter(c for r in grupo for c in r["categorias"])
    candidatas = []
    for c in TEXTOS:
        if n[c] < SOPORTE_MINIMO:
            continue
        frecuencia = Fraction(n[c], n_total)
        # Fraction y no float: el ranking compara valores exactos y solo se
        # redondea al escribir. Con valores redondeados, dos afinidades de
        # 1,244 y 1,236 empatarian en 1,24 y el desempate por categoria las
        # invertiria (spec, «Empate total y valores exactos»).
        candidatas.append((frecuencia, frecuencia / frec_general[c], c))
    candidatas.sort(key=lambda t: (-t[0], -t[1], t[2]))

    tomadas: set[str] = set()
    salida = []
    for frecuencia, afinidad, c in candidatas[:MAX_RECOMENDACIONES]:
        fotos = [r["sha256"] for r in sorted(grupo, key=_orden_foto)
                 if c in r["categorias"] and r["publicable"] and r["sha256"] not in tomadas][:MAX_FOTOS]
        tomadas.update(fotos)
        salida.append({
            "categoria": c,
            "frecuencia": float(round(frecuencia, 3)),
            "afinidad": float(round(afinidad, 2)),
            "imagenes": n[c],
            "fotos": fotos,
        })
    return salida


def agregar(registros: list[dict], version: str, umbral: int) -> tuple[dict, dict[str, int]]:
    """(ReglasDiseno, formas excluidas por raras con su conteo de aptas).

    `registros` ya validados. Cuentan las aptas con diseno; en `por_forma`,
    solo las de las 5 formas. Una forma rara sigue en `por_forma` con lista
    vacia y sus imagenes cuentan en `general`.
    """
    excluidas = clases_raras(conteo_aptas(registros, FORMAS), umbral)
    con_diseno = [r for r in registros if r["apta"] and r["diseno"] == "con_diseno"]
    n_general = Counter(c for r in con_diseno for c in r["categorias"])
    # Solo se divide por la de categorias presentes: una categoria con n >= 5 en
    # una forma esta al menos 5 veces en general.
    frec_general = {c: Fraction(n, len(con_diseno)) for c, n in n_general.items()}

    por_forma = {}
    for f in FORMAS:
        grupo = [r for r in con_diseno if r["forma"] == f]
        por_forma[f] = {
            "imagenes_con_diseno": len(grupo),
            "recomendaciones": [] if f in excluidas else _recomendaciones(grupo, frec_general),
        }
    reglas = {
        "version": version,
        "imagenes": {
            "etiquetadas": len(registros),
            "aptas": sum(1 for r in registros if r["apta"]),
            "con_diseno": len(con_diseno),
        },
        "categorias": {c: {"nombre": nombre, "descripcion": desc} for c, (nombre, desc) in TEXTOS.items()},
        "por_forma": por_forma,
        "general": _recomendaciones(con_diseno, frec_general),
    }
    return reglas, excluidas


def fotos_del_artefacto(reglas: dict) -> list[str]:
    """sha256 distintos de todas las listas `fotos`, ordenados: lo que sube subir_referencias."""
    listas = [reglas["general"], *(f["recomendaciones"] for f in reglas["por_forma"].values())]
    shas = sorted({s for recs in listas for r in recs for s in r["fotos"]})
    # Cada sha256 acaba en una ruta del bucket: uno mal formado no se sube.
    if not all(isinstance(s, str) and _SHA256.fullmatch(s) for s in shas):
        raise ValueError("el artefacto trae un sha256 mal formado en `fotos`")
    return shas


def describir(reglas: dict, excluidas: dict[str, int], umbral: int) -> str:
    """Resumen para la consola y la FICHA (U.4): cada forma y cada exclusion con su conteo."""
    def cats(recs: list[dict]) -> str:
        return ", ".join(r["categoria"] for r in recs) or f"sin recomendaciones (N < {DATOS_SUFICIENTES} o ninguna con n >= {SOPORTE_MINIMO})"

    lineas = [f"version: {reglas['version']}", f"imagenes: {reglas['imagenes']}"]
    for f, datos in reglas["por_forma"].items():
        if f in excluidas:
            lineas.append(f"{f}: {excluidas[f]} aptas -> excluida (clase rara: menos de {umbral})")
        else:
            lineas.append(f"{f}: {datos['imagenes_con_diseno']} con diseno -> {cats(datos['recomendaciones'])}")
    lineas.append(f"general: {reglas['imagenes']['con_diseno']} con diseno -> {cats(reglas['general'])}")
    lineas.append(f"fotos distintas en el artefacto (las que sube subir_referencias): {len(fotos_del_artefacto(reglas))}")
    return "\n".join(lineas)


def generar(ruta_etiquetas: Path, umbral: int) -> tuple[bytes, str]:
    """(bytes del artefacto, resumen). Falla si las etiquetas no validan o `general` queda vacia."""
    registros = cargar(ruta_etiquetas)
    # Los criterios son uno solo (lo exige el validador); el hash identifica el
    # archivo exacto de etiquetas con que se agrego.
    version = f"{registros[0]['criterios']}+{hashlib.sha256(ruta_etiquetas.read_bytes()).hexdigest()[:12]}"
    reglas, excluidas = agregar(registros, version, umbral)
    if not reglas["general"]:
        # Sin general la API responderia sin_datos en el despliegue, que la
        # spec prohibe («Recomendacion general siempre disponible»).
        raise ValueError(f"general vacia: menos de {DATOS_SUFICIENTES} imagenes con diseno o ninguna categoria con n >= {SOPORTE_MINIMO}")
    contenido = json.dumps(reglas, ensure_ascii=False, indent=2) + "\n"
    return contenido.encode("utf-8"), describir(reglas, excluidas, umbral)


def main() -> None:
    parser = argparse.ArgumentParser(prog="entrenamiento.reglas_diseno")
    parser.add_argument("etiquetas", type=Path, help="archivo versionado de etiquetas")
    parser.add_argument("--salida", type=Path, default=RUTA_REGLAS, help=f"por defecto {RUTA_REGLAS}")
    args = parser.parse_args()
    contenido, resumen = generar(args.etiquetas, tarea(cargar_config(), "forma")["umbral_clase_rara"])
    args.salida.write_bytes(contenido)
    print(resumen)
    print(f"escrito: {args.salida}")


if __name__ == "__main__":
    main()
