"""Forma de las unas de la foto entera con la CNN de forma: carga, decision y aislamiento.

Es una interpretacion estetica, no una medicion: decide si la recomendacion de
diseno va por forma o en general. El clasificador (.tflite exportado por
services/vision/entrenamiento con la tarea "forma") es opcional: sin el, o si
no cumple lo que exige design.md, todo analisis ok sale con forma_unas
no_concluyente / modelo_no_entrenado. Ningun fallo suyo cambia el resto del
analisis ni produce un 5xx.

Privacidad: nada de este modulo escribe en logs la imagen, la clase ni la
confianza. Solo rutas de archivos del servidor y tipos de excepcion.
"""

import json
import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import get_args

import numpy as np
from ai_edge_litert.interpreter import Interpreter

from . import clinico
from .esquemas import Forma, FormaUnas, Modelo, MotivoForma

log = logging.getLogger(__name__)

TAREA = "forma"
FORMAS: tuple[str, ...] = get_args(Forma)
OTRA_FORMA = "otra_forma"
CLASES_ADMITIDAS = frozenset((*FORMAS, OTRA_FORMA))
# Mismo lado que el clasificador clinico y que [tareas.forma] de services/vision/config.toml.
LADO = clinico.LADO
# design.md, "Garantia de resultado": MobileNetV3Small en CPU tarda decenas de ms;
# 2 s solo salta si algo va mal y deja el analisis dentro de lo que la clienta espera.
TIEMPO_MAXIMO_S = 2.0
# Una salida softmax suma 1 salvo error de redondeo float32 (~1e-6); 0,01 es la
# tolerancia de design.md y deja fuera cualquier vector que no sea una distribucion.
TOLERANCIA_SUMA = 0.01


def no_concluyente(motivo: MotivoForma) -> FormaUnas:
    return FormaUnas(estado="no_concluyente", motivo=motivo, forma=None, confianza=None)


SIN_MODELO = no_concluyente("modelo_no_entrenado")


class ClasificadorNoDisponible(RuntimeError):
    pass


@dataclass(frozen=True)
class ClasificadorForma:
    # Tensor (LADO, LADO, 3) RGB float32 0-255 -> probabilidades (n_etiquetas,).
    # Se inyecta para probar la decision con un clasificador falso.
    predecir: Callable[[np.ndarray], np.ndarray]
    etiquetas: tuple[str, ...]
    # Viaja en metadatos.json: cambiarla no exige reentrenar (design.md, "Confianza minima").
    confianza_minima: float
    modelo: Modelo
    clases_no_fiables: frozenset[str] = frozenset()


def decidir(probs: np.ndarray, c: ClasificadorForma) -> FormaUnas:
    """Pasos 2-5 de la precedencia de design.md; el 1 (salida ilegible) es de clasificar().

    Siempre devuelve la forma mas cercana que da el modelo: la clienta recibe
    recomendaciones por forma aunque la CNN dude. Lo que antes era una abstencion
    (confianza_baja, clase_no_fiable, otra_forma) ahora sale como ok con
    `baja_confianza=True`, para que el front avise de que es aproximada. Si gana
    otra_forma (que no es una forma que mostrar) se toma la mejor de las 5.

    Se compara el valor redondeado a 3 decimales, el mismo que viaja en confianza:
    un float32(0.7) = 0,69999999 frente a un minimo de 0,7 no sale baja_confianza
    con una confianza publicada de 0,700.
    """
    i = int(np.argmax(probs))  # empate: gana la primera de etiquetas.json, reproducible
    clase, p = c.etiquetas[i], round(float(probs[i]), 3)
    dudosa = p < c.confianza_minima or clase in c.clases_no_fiables
    if clase == OTRA_FORMA:
        i = max((k for k, e in enumerate(c.etiquetas) if e in FORMAS), key=lambda k: probs[k])
        clase, p = c.etiquetas[i], round(float(probs[i]), 3)
        dudosa = True
    return FormaUnas(estado="ok", motivo=None, forma=clase, confianza=p, baja_confianza=dudosa)


def _con_tiempo_maximo(predecir: Callable[[np.ndarray], np.ndarray], x: np.ndarray) -> np.ndarray:
    """predecir(x), o TimeoutError si tarda mas de TIEMPO_MAXIMO_S.

    Hilo daemon y no un ThreadPoolExecutor: un modelo colgado deja su hilo vivo, y
    los del executor no son daemon y bloquearian el apagado del proceso.
    """
    salida: list = []

    def correr() -> None:
        try:
            salida.append(predecir(x))
        except BaseException as exc:  # se relanza en el hilo de la peticion
            salida.append(exc)

    hilo = threading.Thread(target=correr, daemon=True)
    hilo.start()
    hilo.join(TIEMPO_MAXIMO_S)
    if not salida:
        raise TimeoutError
    if isinstance(salida[0], BaseException):
        raise salida[0]
    return salida[0]


def clasificar(c: ClasificadorForma | None, foto_224_bgr: np.ndarray) -> FormaUnas:
    """forma_unas de un analisis ok. Nunca lanza.

    `foto_224_bgr` es la foto entera normalizada como en el entrenamiento
    (unas.recorte_primer_plano: pad a cuadrado de 224, sin estirar ni recortar).
    """
    if c is None:
        return SIN_MODELO
    try:
        probs = np.asarray(_con_tiempo_maximo(c.predecir, clinico.entrada(foto_224_bgr)), dtype=np.float64).reshape(-1)
        if (
            probs.shape != (len(c.etiquetas),)
            or not np.all(np.isfinite(probs))
            or np.any(probs < 0)
            or abs(float(probs.sum()) - 1.0) > TOLERANCIA_SUMA
        ):
            raise ValueError("la salida no es una distribucion de probabilidad")
        return decidir(probs, c)
    except Exception as exc:  # cualquier fallo -> clasificacion_fallida, nunca 5xx
        # Solo el tipo: el mensaje podria arrastrar valores de la salida.
        log.warning("Clasificacion de forma fallida (%s)", type(exc).__name__)
        return no_concluyente("clasificacion_fallida")


# --- carga -------------------------------------------------------------------


def _etiquetas(etiquetas_json: object, carpeta: Path) -> tuple[str, ...]:
    try:
        # Formato de entrenamiento.modelo._exportar: {"0": "clase", "1": ...}.
        etiquetas = tuple(etiquetas_json[str(i)] for i in range(len(etiquetas_json)))
    except (KeyError, TypeError) as exc:
        raise ClasificadorNoDisponible(f"{carpeta}: etiquetas.json no va de 0 a n-1") from exc
    # "Clases que no casan" de design.md, exactamente. Sin otra_forma el modelo es valido.
    if not all(isinstance(e, str) for e in etiquetas) or not set(etiquetas) <= CLASES_ADMITIDAS:
        raise ClasificadorNoDisponible(f"{carpeta}: etiquetas fuera de {sorted(CLASES_ADMITIDAS)}")
    if len(set(etiquetas)) != len(etiquetas):
        raise ClasificadorNoDisponible(f"{carpeta}: etiquetas repetidas")
    if len(etiquetas) < 2 or not set(etiquetas) & set(FORMAS):
        raise ClasificadorNoDisponible(f"{carpeta}: hacen falta 2 clases o mas y al menos una forma")
    return etiquetas


def _confianza_minima(metadatos: dict) -> float:
    valor = metadatos.get("confianza_minima_forma")
    if isinstance(valor, bool) or not isinstance(valor, int | float) or not 0 <= valor <= 1:
        raise ClasificadorNoDisponible("metadatos.json: confianza_minima_forma falta o no esta entre 0 y 1")
    return float(valor)


def _clases_no_fiables(metadatos: dict) -> frozenset[str]:
    """Claves de metadatos.clases_no_fiables ({clase: motivo}) que son formas; si falta, ninguna.

    Las claves que no son formas se ignoran: final_forma.py escribe siempre
    "otra_forma" (excluida del entrenamiento), que no es una forma que mostrar.
    """
    datos = metadatos.get("clases_no_fiables", {})
    if not isinstance(datos, dict):
        raise ClasificadorNoDisponible("metadatos.json: clases_no_fiables debe ser un objeto {clase: motivo}")
    return frozenset(datos) & frozenset(FORMAS)


def _interprete(ruta: Path, n_clases: int) -> Callable[[np.ndarray], np.ndarray]:
    """Como clinico._interprete pero sin preserve_all_tensors: aqui no hay embedding
    que leer, y preservarlos costaria ~23 MB de memoria sin uso."""
    try:
        it = Interpreter(model_path=str(ruta))
        it.allocate_tensors()
    except (ValueError, RuntimeError) as exc:
        raise ClasificadorNoDisponible(f"{ruta}: no es un modelo TFLite valido ({type(exc).__name__})") from exc
    ent, sal = it.get_input_details()[0], it.get_output_details()[0]
    if tuple(ent["shape"]) != (1, LADO, LADO, 3) or tuple(sal["shape"]) != (1, n_clases):
        raise ClasificadorNoDisponible(f"{ruta}: se esperaba entrada (1, {LADO}, {LADO}, 3) y salida (1, {n_clases})")
    if ent["dtype"] != np.float32 or sal["dtype"] != np.float32:
        raise ClasificadorNoDisponible(f"{ruta}: el modelo debe tener entrada y salida float32")
    # Un interprete de LiteRT no admite llamadas concurrentes y FastAPI atiende en varios hilos.
    candado = threading.Lock()

    def predecir(x: np.ndarray) -> np.ndarray:
        with candado:
            it.set_tensor(ent["index"], x[None])
            it.invoke()
            return it.get_tensor(sal["index"])[0].copy()

    return predecir


def cargar(carpeta: Path) -> ClasificadorForma:
    """Carpeta con modelo.tflite, etiquetas.json y metadatos.json (la de `exportado/`).

    Valida todo lo barato antes de abrir el .tflite.
    """
    try:
        etiquetas_json = json.loads((carpeta / "etiquetas.json").read_text(encoding="utf-8"))
        metadatos = json.loads((carpeta / "metadatos.json").read_text(encoding="utf-8"))
    # RecursionError: un JSON muy anidado la lanza y tumbaria el arranque.
    except (OSError, ValueError, RecursionError) as exc:
        raise ClasificadorNoDisponible(f"{carpeta}: etiquetas.json o metadatos.json ilegible ({type(exc).__name__})") from exc
    if not isinstance(metadatos, dict) or metadatos.get("tarea") != TAREA:
        raise ClasificadorNoDisponible(f"{carpeta}: metadatos.tarea no es '{TAREA}'")
    etiquetas = _etiquetas(etiquetas_json, carpeta)
    confianza_minima = _confianza_minima(metadatos)
    no_fiables = _clases_no_fiables(metadatos)
    try:
        modelo = Modelo(nombre=str(metadatos["model"]["name"]), version=str(metadatos["model"]["version"]))
    except (KeyError, TypeError) as exc:
        raise ClasificadorNoDisponible(f"{carpeta}: metadatos.json sin model.name / model.version") from exc
    return ClasificadorForma(
        predecir=_interprete(carpeta / "modelo.tflite", len(etiquetas)),
        etiquetas=etiquetas,
        confianza_minima=confianza_minima,
        modelo=modelo,
        clases_no_fiables=no_fiables,
    )


def cargar_opcional(carpeta: Path) -> ClasificadorForma | None:
    """Como cargar(), pero sin clasificador devuelve None y deja el motivo en el log, una vez."""
    if not carpeta.is_dir():
        # Estado normal hasta que se entrene y copie el modelo (tareas 2.3 y U.7).
        log.info("Sin clasificador de forma en %s: forma_unas saldra con modelo_no_entrenado", carpeta)
        return None
    try:
        return cargar(carpeta)
    except ClasificadorNoDisponible as exc:
        log.warning("Clasificador de forma ignorado, forma_unas saldra con modelo_no_entrenado: %s", exc)
        return None
