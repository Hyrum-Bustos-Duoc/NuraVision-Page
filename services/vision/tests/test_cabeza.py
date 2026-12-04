"""modelo.cabeza: con 0 capas ocultas es la cabeza original, capa por capa.

Necesita TensorFlow (venv de entrenamiento); sin el, se salta. No carga pesos
de ImageNet: la cabeza se prueba sobre una entrada de embeddings.
"""

import numpy as np
import pytest

keras = pytest.importorskip("keras")
pytest.importorskip("tensorflow")

from entrenamiento import modelo  # noqa: E402

D, N_CLASES, SEMILLA = 576, 9, 20261027


def _con_semilla(construir):
    keras.backend.clear_session()
    modelo.fijar_determinismo(SEMILLA)
    entrada = keras.Input((D,))
    return keras.Model(entrada, construir(entrada))


def _original(x):
    # La cabeza de construir anterior al 2026-11-30, linea por linea. El orden
    # de creacion importa: Keras 3 sortea la inicializacion de la Dense segun
    # cuantas capas con semilla (Dropout) se crearon antes.
    x = keras.layers.Dropout(0.2)(x)
    return keras.layers.Dense(N_CLASES, activation="softmax")(x)


def test_sin_capa_oculta_reproduce_la_cabeza_original():
    original = _con_semilla(_original)
    nueva = _con_semilla(lambda x: modelo.cabeza(x, N_CLASES, 0.2))

    assert [type(c).__name__ for c in nueva.layers] == [type(c).__name__ for c in original.layers]
    assert [c.get_config() | {"name": None} for c in nueva.layers[1:]] == \
           [c.get_config() | {"name": None} for c in original.layers[1:]]
    for a, b in zip(nueva.get_weights(), original.get_weights()):
        np.testing.assert_array_equal(a, b)
    x = np.random.default_rng(0).normal(size=(4, D)).astype(np.float32)
    np.testing.assert_array_equal(nueva.predict(x, verbose=0), original.predict(x, verbose=0))


@pytest.mark.parametrize("capas", [1, 2])
def test_capas_ocultas_agregan_dense_y_dropout(capas):
    m = _con_semilla(lambda x: modelo.cabeza(x, N_CLASES, 0.3, capas, 64, "gelu"))
    tipos = [type(c).__name__ for c in m.layers[1:]]
    assert tipos == ["Dropout"] + ["Dense", "Dropout"] * capas + ["Dense"]
    ocultas = [c for c in m.layers if isinstance(c, keras.layers.Dense)][:-1]
    assert all(c.units == 64 and c.get_config()["activation"] == "gelu" for c in ocultas)
    assert all(c.rate == 0.3 for c in m.layers if isinstance(c, keras.layers.Dropout))
    assert m.layers[-1].units == N_CLASES
    # D*64+64 + (64*64+64 si hay 2) + 64*9+9
    assert m.count_params() == D * 64 + 64 + (capas - 1) * (64 * 64 + 64) + 64 * N_CLASES + N_CLASES
