# Ficha: capturas de Instagram de diseno de unas (`instagram_disenos`)

> **Para recomendar disenos y entrenar la CNN de forma.** Las etiquetas de
> este dataset alimentan la agregacion `ReglasDiseno` y el dataset de la tarea
> `forma` del cambio `openspec/changes/recomendaciones-diseno-unas`. No
> entrenan `estado` ni `estado_clinico`. Las imagenes no se versionan: aqui
> solo hay sha256 y etiquetas.

## 1. Origen

| Campo | Valor |
|---|---|
| Archivo | `insta-dataset.zip`, 1.181.532.857 bytes |
| sha256 del zip | `9cf8f829c19b556707b542141303a1573f52742891c580fca3a39e74747ad090` (comprobado el 2026-12-01) |
| Procedencia | Capturas de publicaciones de Instagram de trabajos de manicura, entregadas al estudio por la clienta. Los disenos son de otras manicuristas |
| Entradas | 4.871: 2.435 imagenes PNG, 2.435 entradas `__MACOSX/` (metadatos de macOS, no son imagenes) y 1 directorio |
| Imagenes distintas por sha256 | **2.425** (10 duplicados exactos) |
| Formato | Las 2.435 son PNG por contenido (firma), no solo por extension |
| Licencia | Ninguna. Ver la seccion 3 |

El zip sigue en la raiz del repositorio, ignorado por la regla `*.zip`
(`git check-ignore` lo confirma). Sacarlo del directorio del repositorio es la
tarea U.7. Esta ficha no anota rutas locales.

## 2. Autorizacion

| Fecha | Quien | Alcance |
|---|---|---|
| 2026-11-17 (U.1) | El dueno, en nombre de la clienta | Guardar copias en un bucket privado de Supabase, procesar las imagenes con un servicio de IA externo para etiquetarlas, y **no publicarlas** |
| 2026-12-01 (U.6) | El dueno declaro que la clienta autoriza publicar | Ampliacion para mostrar a visitantes las fotos que el usuario marque `publicable`. **La constancia escrita la conserva el dueno**; no esta en el repositorio |
| 2026-12-01 | El dueno (Hyrum Bustos) | Asume el riesgo de derechos de terceros (decision 9 de `design.md`) |

Desde el 2026-12-03 (U.8, `design.md`) `publicable` es una exclusion: `true`
en toda imagen apta salvo las retiradas a mano. Las fotos solo se muestran
firmadas desde el bucket privado y solo las elegidas en las listas `fotos` del
artefacto de reglas.

## 3. Derechos de terceros

- La clienta puede autorizar lo que hace el estudio con las capturas, pero no
  ceder derechos que no tiene: los disenos son obra de otras manicuristas, y
  las fotos muestran manos de otras personas.
- Las capturas pueden contener usernames, marcas de agua, interfaz de
  Instagram y, en alguna, partes de rostros. Una de la muestra
  (`32a668eb…`) incluye la barra lateral de Instagram con fotos de perfil.
- Mitigacion (`design.md`, decisiones 6 y 9): una foto se retira con
  `publicable: false` (hoy, 1: `32a668eb…`). Las etiquetas no guardan nombre de archivo, username ni texto libre.

## 4. Muestra de 100

| Campo | Valor |
|---|---|
| Extraida | 2026-12-01, en un directorio nuevo fuera del repositorio, con nombre `<sha256>.png` |
| Semilla | **20261201** |
| Comprobacion | El sha256 de cada archivo extraido coincide con su nombre (100/100, 2026-12-01) |
| Dimensiones | 575x568 (71), 569x571 (27), 566x573 (1), 589x572 (1) |

**Semilla:** el dueno fijo `20261201` el 2026-12-01 (la spec decia
`20261117`; se corrige en la rama de la spec). Falta versionar el codigo de
extraccion (tarea 3.1: zip como argumento, tests con zip sintetico).

### Rechazos por motivo

Al recorrer el zip (sin extraer, 2026-12-01):

| Motivo | Entradas |
|---|---|
| Metadatos de macOS (`__MACOSX/`) | 2.435 |
| Directorio | 1 |
| Ruta absoluta o con `..` | 0 |
| No es imagen (por contenido) | 0 |
| Duplicado exacto (mismo sha256) | 10 (cuentan como una sola imagen) |

Al etiquetar la muestra:

| `motivo_no_apta` | Imagenes |
|---|---|
| `duplicada` | 0 (la unica fue reclasificada como apta por el usuario el 2026-12-02) |
| `sin_unas_visibles` | 0 |
| `collage` | 0 |
| `no_es_foto_de_unas` | 0 |

### Los 100 sha256

```
01289f759304056efa0a6f77f3e0822d109511450425cc490362a96da76fc578
02eed44365f7edbbba435044c6a1f6f224688a54ca3f82efc650e7775de415b7
03a9ef0a910864a875adc53f44971e70f9350d5fd22d18d88bcfca559c13f784
058bffcd0275e253c18f170156b5cde820254de415511f6d91adbd42674c43a0
07617b0d1bd776c670ce329cb96f88f2ffea50030c196cdd9de81f4022caa1b6
07b953f225eb096effdeeb38a273e1d4bd6333943196f4059ca145a72702cf20
08ed0f64e6a462aa5e4bcd3de6ac3efbaf108ff9c4b55f73446e0e966e095e67
09d852955dff2df6fa2dce69a5a37654c88619be6fe74fc0b441f40fe0a9e454
10b758371ac5dff77c5613f6db44200705d0b3d8c6986b996c2768de3a26f50d
134286e3951a6599e029be65d98fe815def7be7d3979462dd410d76da6962a41
14cf68e08e909f6956c4d6653403d6024878773fc1c3a65fc1dc0868298ac0f7
1c1cbba08186ddc7bb2e4d34d35db295c5f6aa18e6090e43a340153fba67b5ae
220a7e6ad18a362c5278747abe5bab9c6b3be8be21656b6f3e2f01986afb635a
2999ef95f41920840cedd7bc2b514b6cf7aa666ab98ba28af286180578e6418b
2aeea2364d49f29729875e95ba37dccccff0a9ebf52786aae7d045296bf0eaca
2c7a1fc322476bb201a5973e835681b45b4beec581147c9480a840c55624c5bd
3191507378b991a4aa398c2fe02528eea2de5f7505fc2d86d69b5ca6ad530a7e
31dc82caefbae3dd0838c38cc02df5029e14c1fd4906103ba2978c71d86fe96f
31dd374954c9e5551921faaf9347751b67525a47083b8385fa89f10ecafc849e
325086ff0b94891e371666c05926f6c9e4a3c9f5cd0df0fbf981d7a617af6a08
32a668eb63355e24c2fe9fcf53666fee927c5bfac17055edfc98373fb827fd55
36489330ab3dc35759b01dbc0860dd1716fac7975f1317724b259106612ef3fe
3a333326d96c425e07c532b357d64cba82ed741c9eba5c50008455204b0ec26e
3b20ca300b939bf4b8832cad4c1382eee45557a2ca4770160c8e8be5bfa01c68
3b3088cff2def58ae5209f62a020317f3edb3abcf892bff496bf7b51ab353164
3b66b8cc68ca0657cafb9ecd65daae5b2b6d356f96e717e308d774f322da6a36
4264aa0b63954eef24b104f30b2f55074d3818ad9afb5dfd82de364357c20726
42d6966b56bee9e706042682465d47c42030d83cff7f69c30d47c7fb6f50500d
42e7ec137f5b3521b00e9ac49e42b2cd4df136c5eef4c8c06ab785d4726e6490
43092184b8b7c8ce370c7f1fa4b242425130a2e50226cb93b5108f3d3eb65b96
4906de64b826d5aea645d690001808118f7606de35b260747060d5869df50253
4c4651f2de26999e420e1067f433b8ce3f7c9af181b0c4648ea8bc4e864abc24
54e61f3bc18e5aff7026e28a77320b66979a1ab9ea5c61716624641bc342ede5
575a013660a42dadc98e3d48f36740ec47ebc9f580d53a73f246099a01a8a013
5ce1dfa98407f81d1907dbffb1f520d251161bf33f501293f3dce12e5340acf7
5e6f79047ca854b679f7584e637158a3c3d46f7b329ba51ff11d2ad159e1a48c
66d39d559c64a996681e64b195cc842a8eb305ab2c493cb32516560e3e2b4831
6da55ba92a0a15f0021a2a92e389620e1b6ac2872f6062cad170641132903145
6fbfb5366b021e717cd57d8c601de08fd8507e4b5ba42bbbb124592c64045972
70f92d12eea9dce4ed55244b40a4c47dbf6b027d6aedb988628062819b559bb2
756e69297d4d0c50bdbb2f286fa8b17075dd91d0ba61533273cbf8d2b1652942
7692daf4d5c9cbaa546b8d634306a9ddc1b0eb75016e0c9f7e17c28f01e7c0bd
771617a3311cca586ac86d8380dde08e60479a055a94a7eded6d200a74e94a17
7ba2fc228d59dee541362622c84fdafbd6ac59ebc3e3e3723eeb8a8432defd8c
7bde7d24eb8475f00c4af78f341ac76d1c80ddd0802700adee5ff30978695c36
7e06ca097ddb3360bea4c20a8729bd5fa10e215af7d47751e543dde39905b1c6
803ba37c601a11428f71f346cf26fd535e658e9bcd4436c2bae459e5b9695ee1
812d24572bece2219c61fddc182eed978cb08d39625b83b36b8f42117a700ef0
8432466030ed7b3aac0f203ff08f27a0d6763001576d93a0196734098e5364f2
84e83f78ead078bfa3a8011c9e8bfb49ec25601018176c910d790a5f46c5291c
854d05707641d197f403559cb3510dfd1f8ae2581d5a4fd6ad37453efb5289f9
87bbc6cba43a0d93abec4540b42d947226c51e51197a35173d08dfb56b6f29cf
8a36c7c167ff386dc189003f3c435030594ca2988a68c726ab529eedb20cac29
8b34324732ae09f218c36c5e0eb1e6313e837a90e70f16680fe583d582b0e2b3
8c4d20e21c1c69269e6a050b7d20ee7d20f22dce701b77edfbc071d84eeac4b3
8cbf0247e8a46f555d518165d5fdea19138ec8d628a78dfff36992e1d56c0ee5
940136d82bf0d996b3df45c22b7eac955db439bff98d3866f40fe7a00a539610
95923d1e1be25281f9dbbf541f4e8f11ab80ffab52f8d28cd03311c545e1567b
98152ab439c7c24cb12b5a97604e588232730f2d1f87cecc350f6b83aa43f9c5
98b5ff4b96018738d3ca5535b07d4316764ea5f8274d55c5d92f18556b77f19a
a15d1ad576f99ef96832a61958adefeebfb1f69c6c9c31d975be3330479a2c56
a2c7ec33e55d935333b097ab32b771bb4dfe614320f7e59cf2066a07c4d1d735
a3b428f27c86d7c3120193048f0c21a6a1c5b52067a86349ac8f69aff7469235
a6d0880aa7b1a1e9cc7bd01e019f214f1c328dde48bf1dd1a026279a37ba1c64
aab1bb3e0ab650776ee3c2e3f7e60eb92084e36c15a3dbe30a1d3402fc2bbf44
ae8c98ffeb56d164c4ec72b8afe7c26e60c08d14d31d9a997e6cc44d669bc6c7
b0ea8389f37559bc55d9b5a162a338de788ee88d6531735829bbac456678bc53
b320bd4df884ea2308607761704e01a15565c65d8506717e92771a45d69367fc
b3b726374cf17854dd91bf1dfbba8f00559afbb236f10ec9264b7ee217bedf20
b4ac61cb982f081200a0604b4ff77efa083a4525ee6faf70aca7478d9c901be5
b58f1ee09527be547c338c9255ef9edfd8a881a63f8e39c26c9006713e414eec
b95ae64dd2ad3318aecf4a39725fec8e14b18caf6d1bfa239f9a3e9fa80d96fb
ba754a63e709594094d7a7d3b6b3c36b252a4d9535b9c6435cf90d2ff8100aaf
bd0fde45ee8679f5bb7c96db0b4aabc9f69ee7bf2fea65d78bea7cea375b0377
bd1bf15b35f43bd7602c4f897351e2021eddfb9ebb4331d726972b8836c7a0de
be2773b66e25b63618890e178f3046aab1862b24d5dfba33362555941a3eecf3
be4bbdfdd0f7c70ac08a76dc05c6b24bf6dec9c23a905b1ae7b18d68894053fb
bfda6aef65994fa05307fe9589e0161eabfecedcbe4516b33df35d6364c92ce0
c668bc12a152214f3a19447c77399cb615de10c25a4088dea996b3c21afeebd0
c8c26814f9e164e515024825c9129be8c52dbe41de3717dc3f8d22979f1f317d
ca634d53a805c351470c6f912c53c4199fec50818f220ec0978e19d73353d8c9
cea250889a5702f80bff8ddf4ea5db783ec1be373ed18dd9b19d75dd5699ce90
d3f226a64ed3899515b5fa0d8ec25236a6e1bd4448ca1b8daeb9804b7bde32ef
d59c30a2a5cda89495655d6a21fde67feecb80bfc5341b6fc86980e38a2ebb2b
d5c80a36c30a5a75a9a02c354a9d458410ded68326add1076b8903020901d9b3
d8ef93a1661fbfa0865b40b7b256313925e8bfb5d56ff6d42d3afb334d65e3e3
da261a1b45c534fb2d84cd2de700c861a19560805d202ff3bb23a53072fa02e2
dbdca27d7acae83cfcec6a6a1625bf45ac455b40cdb8290332504b9345b1a0a5
e9c226dc44c3f8a5b2b44240f61b97a6a38fdb5067f5fdb14b97b7615d63b759
ebe61593c5d35312844a15f42e79df585abb610bf2e7ddf5efefdf98471cd191
ecb0cf491c30d5f673289d6d10df776328ff83f866f05c96ea4be1deec916417
eea2b787e9127ef2b2c409c924099c23eeef01334e52f7e690d31d652fb871e7
ef06feedeac7e4b9d91016c91eb919016df91358225b8cda2d84096a89456f7c
ef10f1378628b54309ffa7acf94573341f3c6b43bc6c03fbea5005a17337d84b
f06ee16348a96b1dfc98ba8a8f4c2fcb5bb865a9eee3cfb52a3c9f14fa1bbba3
f13ccb0a1b3875defe686ae4bb8e1891b9053e391ca001b20d9bee0eda90b342
f3f138e63b4837a5d8fa588ac85833e573a31c8455d7815c5b62938e0d6e3382
f4bdd46b082ce86319ca521639456fb77e92af96765eedd572c13175780a5171
fd99a646717d9a02f05f6253172cd854f7a932de5076e5ad5b781924d7d796ac
ff3b18d43a8876b0b306e47fbbfcf827565ba8b55c96f57d4f00f315de26d9cc
```

## 5. Etiquetas

Archivo: [`etiquetas.json`](etiquetas.json), un registro `EtiquetaImagen` por
linea (asi cada correccion de U.3 es un diff de una linea). Validador:

```bash
.venv/bin/python -m entrenamiento.etiquetas_diseno datasets/instagram_disenos/etiquetas.json
```

Etiquetado a ojo por Claude el 2026-12-01, imagen por imagen a resolucion
original, con las definiciones de `design.md` (`criterios: "2026-12-01"`).
Validado por el usuario en U.3 el 2026-12-02 (seccion 8): 5 registros
corregidos.

**Conversion del 2026-12-04 (tarea 2.1)**, una sola pasada con
`etiquetas_diseno.convertir`: `lote` queda `"muestra"`; `etiquetado_por` pasa a
`"claude"` en los 100 (los 5 corregidos en U.3 tenian `"usuario"`; quien
reviso que queda en esta ficha, no en el registro); `publicable` pasa al nuevo
sentido: `true` en las 99 aptas y `false` en la retirada `32a668eb…`
(interfaz de Instagram con fotos de perfil). Ningun otro campo cambio.

Los lotes A y B se incorporan con:

```bash
.venv/bin/python -m entrenamiento.etiquetas_diseno datasets/instagram_disenos/etiquetas.json \
    --incorporar LOTE.json --lote a   # o b; --retirar SHA256 ... para no publicar alguna
```

Un sha256 ya versionado no se toca (conserva retiradas y correcciones a mano),
asi que repetir la orden no cambia nada. Un registro que no valida se deja
fuera y la orden imprime cuantos y por que motivo: esos conteos van a la
seccion 9.

Conteos sacados del validador sobre `etiquetas.json` (2026-12-04):

| | Imagenes |
|---|---|
| Etiquetadas | 100 |
| Por lote | muestra 100, a 1200, b 1125 (B etiquetado por montajes con agentes baratos, sin revision de la duena; precision sin medir) |
| Aptas | 100 |
| Con diseno / sin diseno | 93 / 7 |
| Publicables | 99 |
| Retiradas (aptas con `publicable: false`) | 1 |

| Forma (aptas) | Imagenes | De ellas `con_diseno` (= `N(f)`) |
|---|---|---|
| almendra | 30 | 30 |
| ovalada | 30 | 28 |
| redonda | 20 | **19** |
| cuadrada | 19 | **16** |
| stiletto | 0 | 0 |
| otra_forma | 0 | 0 |
| no_determinable | 1 | 0 |

**`redonda` y `cuadrada` no llegan a `N(f) >= 20`.** `N(f)` cuenta solo las
aptas `con_diseno` (`design.md`, «Definiciones»), y las 7 `sin_diseno` (3
cuadradas, 2 ovaladas, 1 redonda, 1 no_determinable) no cuentan. Con solo esta
muestra, sus listas por forma salen `[]`; dependen del resto del dataset.

| Categoria (una imagen cuenta en hasta 3) | Imagenes |
|---|---|
| arte_a_mano | 63 |
| francesa | 30 |
| color_solido | 27 |
| glitter | 22 |
| pedreria_3d | 18 |
| cromado | 16 |
| degradado | 10 |
| otro | 0 |

`bien_hecha` (calculada): `true` 87, `null` 6, `false` 7. **Es el campo menos
fiable**: a 575 px casi no se ven manchas de cuticula ni bordes, y los 7
`false` son fotos de «antes» (unas naturales sin arreglar o esmalte gastado).
No filtra nada (Q2 = a).

### Interpretaciones que las definiciones no cierran

Se aplicaron igual en las 100. En U.3 el usuario no corrigio ninguna categoria
ni ningun `diseno`; solo la 7 quedo corregida.

1. **`color_solido` en disenos mixtos**: se anota cuando al menos la mitad de
   las unas visibles son de un solo color sin decoracion. Una una de acento
   sobre cuatro lisas lleva `color_solido` + la categoria del acento; un set
   todo decorado sobre base de color no la lleva.
2. **Dorado**: linea o contorno metalico continuo, o lamina (foil) en trazos,
   es `cromado`; escamas o motas sueltas son `glitter`; un motivo pintado en
   dorado (hojas, flores) es `arte_a_mano`.
3. **Ojo de gato / brillo magnetico** (`8432466…`): `glitter`.
4. **`collage`** se reservo para capturas con varias fotos o manos de personas
   distintas. Las dos manos de la misma clienta con el mismo set no son
   collage; tomarlo literal («varias manos») dejaba fuera buena parte de la
   muestra.
5. **Mas de 3 categorias aplicables** (3 imagenes): se eligieron las 3 que
   cubren mas unas.
6. **Fotos de «antes»** (unas naturales sin esmalte): aptas, `sin_diseno`.
7. **Bailarina/coffin**: Claude la etiqueto `otra_forma` (1 imagen,
   `be2773b6…`); el usuario la corrigio a `cuadrada` en U.3. Ninguna imagen
   queda en `otra_forma`.

### Dudosas que se revisaron en U.3

| sha256 | Duda |
|---|---|
| `2c7a1fc322476bb201a5973e835681b45b4beec581147c9480a840c55624c5bd` | Natural corta: `cuadrada` o `redonda` |
| `32a668eb63355e24c2fe9fcf53666fee927c5bfac17055edfc98373fb827fd55` | Captura con interfaz de Instagram y fotos de perfil; foto de «antes». Apta por criterio, nunca publicable |
| `36489330ab3dc35759b01dbc0860dd1716fac7975f1317724b259106612ef3fe` | `cuadrada` o squoval (`otra_forma`) |
| `3b3088cff2def58ae5209f62a020317f3edb3abcf892bff496bf7b51ab353164` | `sin_diseno`, pero puede haber restos de producto |
| `8432466030ed7b3aac0f203ff08f27a0d6763001576d93a0196734098e5364f2` | Ojo de gato: `glitter` o `cromado` (interpretacion 3) |
| `8a36c7c167ff386dc189003f3c435030594ca2988a68c726ab529eedb20cac29` | Francesa pintada o borde libre natural |
| `a3b428f27c86d7c3120193048f0c21a6a1c5b52067a86349ac8f69aff7469235` | Largos distintos y restos de producto: `no_determinable` |
| `ae8c98ffeb56d164c4ec72b8afe7c26e60c08d14d31d9a997e6cc44d669bc6c7` | 4 categorias aplicables; se omitio `cromado` |
| `b4ac61cb982f081200a0604b4ff77efa083a4525ee6faf70aca7478d9c901be5` | Natural de «antes»: forma `cuadrada` dudosa |
| `b95ae64dd2ad3318aecf4a39725fec8e14b18caf6d1bfa239f9a3e9fa80d96fb` | Natural de «antes»: forma `cuadrada` dudosa |
| `c8c26814f9e164e515024825c9129be8c52dbe41de3717dc3f8d22979f1f317d` | Foto con luz ultravioleta: color y calidad no evaluables |
| `ca634d53a805c351470c6f912c53c4199fec50818f220ec0978e19d73353d8c9` | 4 categorias aplicables; se omitio `pedreria_3d` |
| `d3f226a64ed3899515b5fa0d8ec25236a6e1bd4448ca1b8daeb9804b7bde32ef` | 5 categorias aplicables; se omitieron `degradado` y `pedreria_3d` |
| `d5c80a36c30a5a75a9a02c354a9d458410ded68326add1076b8903020901d9b3` | Rosa con brillo leve: `color_solido` o `cromado` (perlado) |
| `d8ef93a1661fbfa0865b40b7b256313925e8bfb5d56ff6d42d3afb334d65e3e3` Claude la marco `duplicada` (mismo set que `a6d0880a…`). El usuario la reclasifico como apta el 2026-12-02: es otra foto del mismo carrusel, no otro recorte de la misma foto |
| `eea2b787e9127ef2b2c409c924099c23eeef01334e52f7e690d31d652fb871e7` | Esmalte gastado con una rota: `color_solido` con calidad `false` |
| `ef10f1378628b54309ffa7acf94573341f3c6b43bc6c03fbea5005a17337d84b` | `sin_diseno` con borde libre blanco natural, o francesa |
| `f13ccb0a1b3875defe686ae4bb8e1891b9053e391ca001b20d9bee0eda90b342` | Una sola una con lamina dorada sobre unas naturales: `cromado` |

Ademas, la frontera `almendra`/`ovalada` en unas largas de punta redondeada
es la decision de forma menos estable de toda la muestra, y la que mas pesa
en Q5 (>= 85/100 sin correccion en `forma`).

### Clases de la CNN de forma (umbral de clase rara = 30)

Salida de la preparacion (`entrenamiento.preparar_forma`) con las etiquetas
versionadas al 2026-12-04, solo la muestra. Cuenta las aptas por forma de
`[tareas.forma].clases_entrenamiento`; `no_determinable` (1) nunca entra.

| Forma | Aptas | Estado |
|---|---|---|
| almendra | 30 | se entrena |
| ovalada | 30 | se entrena |
| redonda | 20 | **excluida** (< 30) |
| cuadrada | 19 | **excluida** (< 30) |
| stiletto | 0 | **excluida** (< 30) |
| otra_forma | 0 | **excluida** (< 30) |

**Con la muestra sola el modelo tendria 2 clases (almendra y ovalada)** y no
podria decir ni `redonda` ni `cuadrada`. No es el dataset de la tarea 2.3: hace
falta al menos el lote A (U.9). Con muestra + A, `design.md` cuenta stiletto 7
como unica excluida. No se ha preparado el dataset con el zip real: no esta en
esta maquina (2026-12-04).

### Reglas de diseno (tarea 2.4) y copias del bucket (tarea 2.5)

El artefacto versionado `services/api/app/vision/reglas_diseno.json` **no se
ha generado todavia**: se genera cuando muestra + A (+ B) pasen el validador
(U.9, 2.1). Desde `services/vision/`:

```bash
.venv/bin/python -m entrenamiento.reglas_diseno datasets/instagram_disenos/etiquetas.json
```

Escribe por defecto en la ruta de la API (`--salida` para otra), con el
umbral de clase rara de `config.toml`, e imprime cada forma con su conteo,
las excluidas con el umbral y cuantas fotos distintas usa. Mismas etiquetas
=> mismos bytes. Se niega a escribir si `general` queda vacia. Ese resumen
es el que se pega aqui para U.4.

Prueba solo con la muestra (2026-12-04, escrita fuera del repo, no
versionada): version `2026-12-01+48be5adaaf2c`, 100 etiquetadas, 100 aptas,
93 con diseno.

| Lista | Imagenes con diseno | Recomendaciones |
|---|---|---|
| almendra | 30 | arte_a_mano, francesa, pedreria_3d |
| ovalada | 28 | arte_a_mano, color_solido, francesa |
| cuadrada | 19 aptas | excluida (clase rara, < 30) |
| redonda | 20 aptas | excluida (clase rara, < 30) |
| stiletto | 0 aptas | excluida (clase rara, < 30) |
| general | 93 | arte_a_mano, francesa, color_solido |

40 fotos distintas en las listas. Pasa la validacion `ReglasDiseno` de la
API. Solo 2 de 5 formas tienen lista con la muestra: no sirve para U.4.

Subida de las copias (U.5, la ejecuta el dueno con la clave solo en su
terminal; solo sube los sha256 de las listas `fotos` del artefacto vigente y
no sobrescribe los que ya estan):

```bash
export SUPABASE_URL=https://<proyecto>.supabase.co
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
.venv/bin/python -m entrenamiento.subir_referencias --zip RUTA/insta-dataset.zip
# o, con el zip ya extraido (capturas sin tocar):
.venv/bin/python -m entrenamiento.subir_referencias --carpeta RUTA/insta-dataset
```

Sin clave ni red, `--dry-run DIR_FUERA` escribe las copias en un directorio
fuera del repo y no sube nada. No sirve `datasets/insta-limpio-v2/imagenes/`:
son las versiones de 224 px para entrenar. Medido el 2026-12-05 con el
artefacto vigente (72 fotos): 2,6 MB en total, la mayor 51.721 bytes.

Imprime el total en MB antes de subir (aborta si pasa de 500 MB o si una
copia pasa de 1 MB) y al final cuantas subio, cuantas ya estaban y cuantas
fallaron. Si se regenera el artefacto, se vuelve a ejecutar.

## 6. Politica de datos

Resumen de `design.md`, «Politica de datos». Retencion: las fotos se
mantienen sin fecha de borrado y se borran solo si la persona fotografiada lo
pide (decision del 2026-12-04, decision 15 de `design.md`; reemplaza Q4, que
fijaba el 2026-12-18).

| Que | Donde | Retencion |
|---|---|---|
| `insta-dataset.zip` | Hoy en la raiz del repo, ignorado; fuera del repo tras U.7 | Sin fecha de borrado; se borra si la persona fotografiada lo pide |
| Muestra extraida (100) | Directorio fuera del repo | Sin fecha de borrado; se borra si la persona fotografiada lo pide |
| Imagenes enviadas a Claude para etiquetar (las 100 de la muestra, 2026-12-01) | Servicio de IA externo | La del proveedor (autorizado en U.1) |
| Etiquetas (sha256 + etiquetas + `publicable`) | Este directorio, versionadas | Mientras se usen las reglas |
| Resultados por imagen de la comparacion (3.3) | Fuera del repo | Igual que las fotos |
| Conteos agregados | Esta ficha | Permanente; no contienen datos de nadie |
| Fotos publicadas | Bucket publico `inspiracion-diseno` | Sin fecha (Q7); se retiran con `publicable: false` |
| Copias de las aptas | Bucket privado `referencias-diseno` | Sin fecha de borrado; se borra la copia de quien lo pida |

No contiene datos biometricos de clientas del estudio.

## 7. Pendiente

- **U.9**: entregar los archivos de los lotes A y B. Sin ellos, 2.1 queda
  solo con la muestra convertida y 2.2 no tiene datos para 2.3 (seccion 5,
  «Clases de la CNN de forma»).
- **2.4**: generar `reglas_diseno.json` con muestra + A (+ B) en cuanto pasen
  el validador (comando en la seccion 5, «Reglas de diseno»), y despues U.4.
- **U.5**: subir las copias con `entrenamiento.subir_referencias` y anotar
  aqui el total y la fecha.
- **3.1**: versionar la extraccion de la muestra y resolver la semilla
  (seccion 4).
- **3.3**: comparar la forma a ojo con `forma_predominante` del pipeline con
  el arnes y pasar aqui la matriz agregada.
- **U.6**: citar la constancia de la ampliacion para publicar.
- **U.7**: sacar el zip del directorio del repositorio.

## 8. Resultado de U.3 (2026-12-02)

El usuario reviso las 100 etiquetas: 95 confirmadas y 5 corregidas. Correcciones
de `forma`: 4. Correcciones de `diseno`: 0. Una imagen paso de `duplicada` a
apta. Ambos campos superan 85/100 sin correccion: se autoriza escalar al resto.

## 9. Registros de los lotes A y B dejados fuera

Ninguno todavia: los lotes no se han incorporado (U.9). Aqui van, por lote,
cuantos registros dejo fuera `--incorporar` y por que motivo.
