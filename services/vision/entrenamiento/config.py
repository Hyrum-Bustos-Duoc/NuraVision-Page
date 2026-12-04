"""Carga y valida config.toml. Logica pura: no importa TensorFlow."""

import re
import tomllib
import unicodedata
from pathlib import Path

RUTA_POR_DEFECTO = Path(__file__).resolve().parent.parent / "config.toml"
# Raiz del repositorio. Las herramientas que leen fotos de personas o escriben
# listas con nombres de archivo se niegan a hacerlo aqui dentro: un `git add .`
# las subiria.
RAIZ_REPO = Path(__file__).resolve().parents[3]

# Solo arquitecturas cuyo modelo Keras incluye el reescalado de entrada y por
# tanto reciben RGB 0-255 tal cual. MobileNetV2 (y ResNet, etc.) exigen
# preprocess_input externo: si se colaran aqui, el modelo entrenaria con la
# escala equivocada sin dar ningun error.
ARQUITECTURAS = {
    "MobileNetV3Small",
    "MobileNetV3Large",
    "EfficientNetB0",
    "EfficientNetB1",
    "EfficientNetB2",
}

# Las tareas esteticas (forma, estado) no pueden tener clases clinicas. Una
# clase con estos terminos convertiria el clasificador en un dispositivo medico
# de facto, con un dataset que no lo soporta: un falso negativo confiado sobre
# una lesion es el peor resultado posible. Se rechaza al cargar, no se confia
# en la revision. La unica excepcion es TAREA_CLINICA, con su lista cerrada.
# Incluye los equivalentes en ingles: los datasets publicos de unas (p. ej.
# datasets/kaggle_nail/) nombran sus carpetas en ingles, y copiar una de esas
# clases tal cual no debe colarse por diferencia de idioma.
TERMINOS_CLINICOS = (
    "hongo", "micosis", "onicomicosis", "psoriasis", "melanoma", "cancer",
    "tumor", "infeccion", "paroniquia", "onicolisis", "lesion", "enfermedad",
    "fungus", "fungal", "onychomycosis", "infection", "paronychia",
    "onycholysis", "disease", "clubbing",
)

# Decision del dueno del 2026-11-12 (openspec/changes/reporte-clinico-unas).
# Unica tarea que admite clases clinicas, y solo exactamente estas 9: ni una
# mas (tampoco melanoma) ni una menos. Viven aqui y no en config.toml para que
# levantar la guarda exija un diff de Python revisado, no editar un TOML.
# `sin_senales` y no "normal": el sistema puede decir que no ve las senales que
# conoce, nunca que una una esta sana. `otra` se entrena pero nunca sale del
# servicio.
TAREA_CLINICA = "estado_clinico"
SIN_SENALES = "sin_senales"
OTRA = "otra"
CLASES_CLINICAS = (
    "linea_beau", "linea_oscura", "acropaquia", "linea_mees", "onicolisis",
    "una_terry", "mancha_blanca", SIN_SENALES, OTRA,
)
# Senales en las que decir sin_senales seria el error mas grave (metricas M1
# del entrenamiento y H1 del arnes).
SENALES_GRAVES = ("linea_oscura", "acropaquia")
# Decision de producto 2026-11-17: el servicio no nombra nunca estas senales,
# con ningun modelo (services/api/app/vision/clinico.py, misma constante; un
# test de services/api comprueba que las dos copias coinciden). Las metricas de
# aceptacion (M1-M4) deben medir ese sistema, no uno que todavia las nombra.
CLASES_NUNCA_NOMBRADAS = frozenset({"linea_mees", "acropaquia"})

# Equivalentes de los ids clinicos que tambien se rechazan fuera de
# TAREA_CLINICA. Igual que TERMINOS_CLINICOS y los ids, se buscan como
# subcadena del nombre normalizado (ver _normalizar): "White-Spots",
# "linea_oscura2" o "posible_linea_beau" los contienen (QA 2026-11-12).
EQUIVALENTES_CLINICOS = (
    # carpetas de Nail.zip (Kaggle) tal como vienen en el zip, salvo las que
    # van en PALABRAS_CLINICAS
    "beau_s line", "black line", "clubbing", "mees_ line",
    "onycholysis", "terry_s nail", "white spot",
    # sinonimos de linea_oscura
    "melanoniquia", "melanonychia",
    # carpetas de archive (2).zip (docs/preparacion-modelo.md, seccion 2)
    "healthy nail", "onychogryphosis", "onicogrifosis", "blue finger", "pitting",
    # raices de "una" en la jerga clinica (leukonychia, koilonychia, leuconiquia,
    # coiloniquia...). Ninguna palabra de cuidado estetico las contiene.
    "onych", "oniquia",
)
# Ids y nombres que se buscan como palabra entera (con plural en -s/-es), no
# como subcadena: son cortos o comunes y como subcadena darian falsos positivos
# ("beau" esta en "beauty", "normal" en "forma_normalizada"). Por eso "otra"
# sale de los ids y va aqui. "otra", "other" y "normal" se rechazan a proposito:
# son clases de Nail.zip, y "normal"/"sana" afirmarian que una una esta sana
# (ver SIN_SENALES). Limite de palabra = cualquier caracter que no sea letra,
# asi que "Beau's lines", "terry nail" y "otra_2" tambien caen.
PALABRAS_CLINICAS = ("otra", "other", "normal", "sana", "sano", "healthy", "beau", "terry", "mees")

# Marca de las fichas de datasets externos (datasets/*/particion.toml). Esas
# fichas tienen clases clinicas y solo sirven para particionar: si una llega
# aqui como config de entrenamiento, se rechaza con un motivo claro.
USO_SOLO_PARTICION = "solo_particion"

# Unicas claves de [aumento]; todas obligatorias.
CLAVES_AUMENTO = ("rotacion", "zoom", "traslacion", "brillo", "contraste")
# Activaciones admitidas para las capas ocultas de la cabeza: las que se
# midieron con experimentos_cabeza.py (docs/experimentos-cabeza.md) y que
# exportan a .tflite float16 y corren en ai-edge-litert 2.3.0
# (test_parrilla.py::test_cada_activacion_corre_en_el_interprete_del_servicio).
ACTIVACIONES = ("relu", "gelu", "swish", "elu", "tanh")
# Unicas claves de [entrenamiento]. unidades y activacion solo son
# obligatorias con capas_ocultas > 0: sin capa oculta no se usan.
CLAVES_ENTRENAMIENTO = (
    "arquitecturas", "lote", "dropout", "capas_ocultas", "unidades", "activacion",
    "fase1_epocas", "fase1_lr", "fase2_epocas", "fase2_lr", "fase2_capas", "paciencia",
)
# Unicas claves de [busqueda_clinica]. Una mal escrita ("activation") se
# ignoraria y la parrilla correria con otro dominio del que se cree.
CLAVES_BUSQUEDA = (
    "pliegues", "arquitecturas", "vistas", "lr", "dropout", "suavizado", "pesos_clase",
    "capas_ocultas", "unidades", "activacion", "early_stopping", "semillas_confirmacion", "margen_cabezal",
    "epocas_max_cabeza", "lote", "ft_capas", "ft_lr", "ft_epocas_max", "tolerancia_cuantizacion",
    "margen_fine_tuning", "max_dif_probabilidad", "margen_aumento", "repeticiones_aumento",
    "precision_minima_por_conjunto", "brillo_minimo", "precision_alguna_senal", "minimo_fotos_clase",
)


def cargar_config(ruta: Path = RUTA_POR_DEFECTO) -> dict:
    with open(ruta, "rb") as f:
        cfg = tomllib.load(f)
    _validar(cfg)
    return cfg


def _validar(cfg: dict) -> None:
    if cfg.get("uso") == USO_SOLO_PARTICION:
        raise ValueError("es una ficha de dataset externo (solo particion), no una config de entrenamiento")
    p = cfg["particion"]
    if not (0 < p["val"] < 1 and 0 < p["test"] < 1 and p["val"] + p["test"] < 1):
        raise ValueError("particion: val y test deben ser fracciones con val + test < 1")

    desconocidas = set(cfg["entrenamiento"]["arquitecturas"]) - ARQUITECTURAS
    if desconocidas:
        raise ValueError(f"arquitecturas no soportadas: {sorted(desconocidas)}")

    if not 0 < cfg["umbral"]["precision_objetivo"] <= 1:
        raise ValueError("umbral.precision_objetivo debe estar en (0, 1]")

    # Keras acepta brillo = 1.0 (puede dejar la foto en negro) y un string falla
    # recien al entrenar; aqui se corta antes. 0.5 = media imagen de
    # desplazamiento, +-128 de brillo, +-50 % de zoom o contraste: mas ya no es
    # una foto plausible de la misma una. En rotacion 0.5 (+-180 grados) es solo
    # el techo de lo que Keras admite con sentido; config.toml usa 0.05.
    # Un bool pasa el isinstance (es int), pero True == 1 y False == 0 quedan
    # fuera del rango, asi que tambien se rechaza sin chequeo aparte.
    aumento = cfg.get("aumento", {})
    if not isinstance(aumento, dict):
        raise ValueError(f"aumento debe ser una tabla [aumento]; vale {aumento!r}")
    # Una clave mal escrita ("rotation") se ignoraria en silencio y el aumento
    # correria con otro valor del que se cree.
    desconocidas = sorted(set(aumento) - set(CLAVES_AUMENTO))
    if desconocidas:
        raise ValueError(
            f"aumento: claves desconocidas {desconocidas}; validas: {list(CLAVES_AUMENTO)}"
        )
    for clave in CLAVES_AUMENTO:
        v = aumento.get(clave)
        if not isinstance(v, (int, float)) or not 0 < v <= 0.5:
            raise ValueError(f"aumento.{clave} debe ser un numero en (0, 0.5]; vale {v!r}")

    _validar_cabeza(cfg["entrenamiento"])
    if "busqueda_clinica" in cfg:
        _validar_parrilla(cfg["busqueda_clinica"], cfg["semilla"])

    for nombre, tarea in cfg["tareas"].items():
        clases = tarea["clases"]
        if len(clases) < 2 or len(set(clases)) != len(clases):
            raise ValueError(f"tarea {nombre}: se necesitan 2+ clases sin repetir")
        if nombre == TAREA_CLINICA:
            if set(clases) != set(CLASES_CLINICAS):
                raise ValueError(
                    f"tarea {nombre}: las clases deben ser exactamente {list(CLASES_CLINICAS)}"
                )
        else:
            clinicas = [c for c in clases if _es_clinica(c)]
            if clinicas:
                raise ValueError(f"tarea {nombre}: clases clinicas no permitidas: {clinicas}")
        if not set(tarea["revision_profesional"]) <= set(clases):
            raise ValueError(f"tarea {nombre}: revision_profesional usa clases inexistentes")
        if tarea.get("lado_minimo", 1) < 1:
            raise ValueError(f"tarea {nombre}: lado_minimo debe ser >= 1")


def _entero(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _numero(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _validar_cabeza(ent: dict) -> None:
    """dropout, capas_ocultas, unidades y activacion de [entrenamiento]. Un
    string o un bool fallaria (o peor, entrenaria con True = 1 capa) recien en
    Keras; aqui se corta antes. unidades y activacion son obligatorias solo con
    capas_ocultas > 0; si estan, se validan igual. Los rangos son los medidos
    (docs/experimentos-cabeza.md): capas 0-2, unidades 64-512, dropout
    0,2-0,5; los topes dejan margen sin admitir absurdos."""
    desconocidas = sorted(set(ent) - set(CLAVES_ENTRENAMIENTO))
    if desconocidas:
        raise ValueError(f"entrenamiento: claves desconocidas {desconocidas}; validas: {list(CLAVES_ENTRENAMIENTO)}")
    d = ent.get("dropout")
    if not _numero(d) or not 0 <= d < 1:
        raise ValueError(f"entrenamiento.dropout debe ser un numero en [0, 1); vale {d!r}")
    c = ent.get("capas_ocultas")
    if not _entero(c) or not 0 <= c <= 2:
        raise ValueError(f"entrenamiento.capas_ocultas debe ser un entero en [0, 2]; vale {c!r}")
    if c > 0 or "unidades" in ent:
        u = ent.get("unidades")
        if not _entero(u) or not 8 <= u <= 1024:
            raise ValueError(f"entrenamiento.unidades debe ser un entero en [8, 1024]; vale {u!r}")
    if c > 0 or "activacion" in ent:
        a = ent.get("activacion")
        if a not in ACTIVACIONES:
            raise ValueError(f"entrenamiento.activacion debe ser una de {list(ACTIVACIONES)}; vale {a!r}")


def _validar_parrilla(b: dict, semilla: int) -> None:
    """Dominio de las dimensiones de la parrilla de cabezales de
    [busqueda_clinica] (openspec/changes/mejora-cabezal-cnn, design.md). Las
    claves previas a ese cambio no se validan aqui: solo se exige que existan
    en CLAVES_BUSQUEDA."""
    desconocidas = sorted(set(b) - set(CLAVES_BUSQUEDA))
    if desconocidas:
        raise ValueError(f"busqueda_clinica: claves desconocidas {desconocidas}; validas: {list(CLAVES_BUSQUEDA)}")
    dominios = {
        "capas_ocultas": (lambda v: _entero(v) and v >= 0, "enteros >= 0"),
        "unidades": (lambda v: _entero(v) and v > 0, "enteros > 0"),
        "activacion": (lambda v: v in ACTIVACIONES, f"valores de {list(ACTIVACIONES)}"),
        # 0 = solo la vista limpia (sin aumento). Un str ("8") fallaria recien en range().
        "vistas": (lambda v: _entero(v) and v >= 0, "enteros >= 0"),
        "dropout": (lambda v: _numero(v) and 0 <= v < 1, "numeros en [0, 1)"),
        "early_stopping": (lambda v: isinstance(v, bool), "booleanos"),
    }
    for clave, (valido, que) in dominios.items():
        valores = b.get(clave)
        if not isinstance(valores, list) or not valores:
            raise ValueError(f"busqueda_clinica.{clave} debe ser una lista no vacia de {que}; vale {valores!r}")
        malos = [v for v in valores if not valido(v)]
        if malos:
            raise ValueError(f"busqueda_clinica.{clave} debe tener {que}; invalidos: {malos!r}")
        # Un valor repetido duplicaria filas con el mismo config_id (QA 2026-11-30).
        repetidos = sorted({repr(v) for v in valores if valores.count(v) > 1})
        if repetidos:
            raise ValueError(f"busqueda_clinica.{clave} no admite valores repetidos; repetidos: {repetidos}")
    s = b.get("semillas_confirmacion")
    # 3 semillas nuevas: la de la particion (y del cribado) ya participo en
    # elegir las candidatas, asi que no puede confirmarlas.
    if (not isinstance(s, list) or len(s) != 3 or not all(_entero(v) for v in s)
            or len(set(s)) != 3 or semilla in s):
        raise ValueError(
            f"busqueda_clinica.semillas_confirmacion debe ser 3 enteros distintos entre si y de semilla "
            f"({semilla}); vale {s!r}")
    m = b.get("margen_cabezal")
    if not _numero(m) or not 0 <= m < 1:
        raise ValueError(f"busqueda_clinica.margen_cabezal debe ser un numero en [0, 1); vale {m!r}")


def _plano(nombre: str) -> str:
    """Minusculas, sin acentos ni caracteres de formato (ancho cero, marcas de
    direccion) y con la "ı" sin punto como "i", que NFKD no descompone."""
    descompuesto = unicodedata.normalize("NFKD", nombre.lower().replace("ı", "i"))
    return "".join(
        ch for ch in descompuesto
        if not unicodedata.combining(ch) and unicodedata.category(ch) != "Cf"
    )


def _normalizar(nombre: str) -> str:
    """_plano sin nada que no sea a-z o 0-9: cualquier separador ("linea.oscura",
    "Línea—Oscura", "beau's") desaparece y queda el nombre pegado."""
    return re.sub(r"[^a-z0-9]", "", _plano(nombre))


_SUBCADENAS = frozenset(
    _normalizar(t)
    for t in TERMINOS_CLINICOS + tuple(c for c in CLASES_CLINICAS if c != OTRA) + EQUIVALENTES_CLINICOS
)
_PALABRAS = re.compile(rf"(?<![a-z])(?:{'|'.join(PALABRAS_CLINICAS)})(?:s|es)?(?![a-z])")


def _es_clinica(clase: str) -> bool:
    """Los ids clinicos se comprueban aparte de TERMINOS_CLINICOS porque
    linea_beau, una_terry o mancha_blanca no contienen ningun termino. Todo se
    compara normalizado: mayusculas, acentos o separadores no cuelan un nombre.

    Limite conocido: letras de otro alfabeto que se parecen a las latinas (una
    "а" cirilica) no se normalizan y desaparecen, asi que pueden partir un id.
    """
    normal = _normalizar(clase)
    return any(t in normal for t in _SUBCADENAS) or _PALABRAS.search(_plano(clase)) is not None


def lado_minimo(cfg: dict, nombre: str) -> int:
    """El de la tarea si lo declara; si no, el global de [imagen]."""
    return tarea(cfg, nombre).get("lado_minimo", cfg["imagen"]["lado_minimo"])


def exigir_fuera_del_repo(ruta: Path, que: str) -> None:
    """Falla si `ruta` cae dentro del repositorio (fotos, anotaciones o listas
    con nombres de archivo: un nombre puede identificar a una persona)."""
    if ruta.expanduser().resolve().is_relative_to(RAIZ_REPO):
        raise ValueError(f"{que} debe estar fuera del repositorio")


def tarea(cfg: dict, nombre: str) -> dict:
    if nombre not in cfg["tareas"]:
        raise ValueError(f"tarea desconocida: {nombre}. Opciones: {sorted(cfg['tareas'])}")
    return cfg["tareas"][nombre]
