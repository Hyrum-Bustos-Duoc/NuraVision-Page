"""La normalizacion del entrenamiento es la de la inferencia.

La cadena completa se prueba en dos mitades que comparten datos.cargar_imagen:
- aqui: lo que recibe el modelo al entrenar (tf.data + aumento) y la media y
  desviacion, que van dentro del modelo;
- en services/api/tests (test_clinico.py, test_primer_plano.py): lo que recibe
  el modelo en el servicio, y el lado.

Necesita TensorFlow (venv de entrenamiento); sin el, se salta. Imagenes
sinteticas, ninguna foto.
"""

import numpy as np
import pytest
from PIL import Image

keras = pytest.importorskip("keras")
pytest.importorskip("tensorflow")

from entrenamiento import datos, modelo  # noqa: E402
from entrenamiento.config import ARQUITECTURAS, cargar_config  # noqa: E402

CFG = cargar_config()
LADO = CFG["imagen"]["lado"]


def test_el_entrenamiento_recibe_exactamente_cargar_imagen(tmp_path):
    # Apaisada y vertical: obligan a rellenar, donde un tamano o un orden de
    # canales distinto se notaria. Ruido para que no haya simetrias.
    rng = np.random.default_rng(20261130)
    archivos = []
    for nombre, forma in (("apaisada.png", (300, 520, 3)), ("vertical.png", (480, 260, 3))):
        Image.fromarray(rng.integers(0, 256, forma, dtype=np.uint8)).save(tmp_path / nombre)
        archivos.append(nombre)

    lote = list(modelo._dataset(tmp_path, archivos, [0, 1], LADO).as_numpy_iterator())

    for (x, _), nombre in zip(lote, archivos):
        assert x.dtype == np.float32
        np.testing.assert_array_equal(x, datos.cargar_imagen(tmp_path / nombre, LADO).astype(np.float32))


def _lote() -> np.ndarray:
    return np.random.default_rng(1).integers(0, 256, (4, LADO, LADO, 3)).astype(np.float32)


def test_el_aumento_no_toca_la_entrada_fuera_del_entrenamiento():
    # val, test y la inferencia no pasan por el aumento; si lo hicieran con
    # training=False, debe ser la identidad.
    x = _lote()
    np.testing.assert_array_equal(np.asarray(modelo._aumento(CFG["aumento"], CFG["semilla"])(x, training=False)), x)


def test_el_aumento_conserva_forma_y_escala_0_255():
    # Un Rescaling(1/255) dentro del aumento haria que el modelo entrenara con
    # 0-1 y se usara con 0-255: no da error, solo lo degrada.
    x = _lote()
    y = np.asarray(modelo._aumento(CFG["aumento"], CFG["semilla"])(x, training=True))
    assert y.shape == x.shape and y.dtype == np.float32
    assert y.min() >= 0 and y.max() <= 255
    assert y.max() > 2  # sigue en 0-255, no en 0-1 ni en -1..1
    assert not np.array_equal(y, x)  # y el aumento si se aplica


def test_el_aumento_es_reproducible_con_la_misma_semilla():
    x = _lote()
    a = modelo._aumento(CFG["aumento"], CFG["semilla"])(x, training=True)
    b = modelo._aumento(CFG["aumento"], CFG["semilla"])(x, training=True)
    np.testing.assert_array_equal(np.asarray(a), np.asarray(b))


def test_brillo_y_contraste_no_salen_correlacionados():
    # Con la misma semilla en las dos capas, el factor de contraste era funcion
    # del desplazamiento de brillo (QA 2026-11-30, corr 0,99999): el modelo solo
    # veia fotos "mas claras y mas contrastadas" o "mas oscuras y planas".
    capas = modelo._aumento(CFG["aumento"], CFG["semilla"]).layers
    brillo = next(c for c in capas if isinstance(c, keras.layers.RandomBrightness))
    contraste = next(c for c in capas if isinstance(c, keras.layers.RandomContrast))
    n = 64
    gris = np.full((n, LADO, LADO, 3), 128, np.float32)  # sin recorte en 0 ni 255
    franjas = gris.copy()
    franjas[:, :, : LADO // 2] = 64
    franjas[:, :, LADO // 2:] = 192
    delta = np.asarray(brillo(gris, training=True)).reshape(n, -1).mean(axis=1) - 128
    factor = np.asarray(contraste(franjas, training=True)).reshape(n, -1).std(axis=1) / 64
    assert delta.std() > 1 and factor.std() > 0.01  # los dos aumentos varian de verdad
    assert abs(np.corrcoef(delta, factor)[0, 1]) < 0.5


def test_val_y_test_no_pasan_por_el_aumento(tmp_path):
    # Si alguien agrega .map(aumento(training=True)) a val o test, el umbral se
    # calibra y la metrica se mide sobre fotos que el servicio nunca ve.
    rng = np.random.default_rng(7)
    particion = {}
    for p in ("train", "val", "test"):
        archivos = []
        for i in range(3):
            nombre = f"{p}_{i}.png"
            Image.fromarray(rng.integers(0, 256, (240, 240, 3), dtype=np.uint8)).save(tmp_path / nombre)
            archivos.append(nombre)
        particion[p] = (archivos, [0, 1, 0])
    aumento = modelo._aumento(CFG["aumento"], CFG["semilla"])
    train, evaluacion = modelo._datasets(tmp_path, particion, LADO, 8, aumento, CFG["semilla"])

    def esperado(p):
        return np.stack([datos.cargar_imagen(tmp_path / a, LADO).astype(np.float32) for a in particion[p][0]])

    for p in ("val", "test"):
        (x, _), = list(evaluacion[p].as_numpy_iterator())
        np.testing.assert_array_equal(x, esperado(p))
    # Control: el mismo camino con aumento si cambia la imagen (sin el, el test
    # de arriba no distinguiria nada).
    (x_train, _), = list(train.as_numpy_iterator())
    assert not np.array_equal(np.sort(x_train.ravel()), np.sort(esperado("train").ravel()))


@pytest.mark.parametrize("arquitectura", sorted(ARQUITECTURAS))
def test_la_media_y_desviacion_van_dentro_del_modelo(arquitectura):
    # El servicio le entrega RGB 0-255 sin restar media ni dividir por
    # desviacion. Solo es correcto si la arquitectura lo hace dentro (y por
    # tanto igual al entrenar y al inferir). Una arquitectura que necesite
    # preprocess_input externo (ResNet50, VGG16...) no debe entrar a la lista.
    base = getattr(keras.applications, arquitectura)(
        include_top=False, weights=None, input_shape=(LADO, LADO, 3)
    )
    assert any(isinstance(c, keras.layers.Rescaling) for c in base.layers)
