# Experimento con embeddings semánticos de Vertex AI

El sitio incorpora un clasificador semántico local utilizable desde el Laboratorio y el API. Esta página describe el ensayo de comparación con el servicio gestionado de Google. [Clasificador operativo y procedencia de sus pesos](../core/semantic/NOTICE.md)

Este experimento mide si un vector semántico identifica el nivel de modelo que requiere una consulta. Nueve ejemplos de referencia representan los tres niveles. El programa obtiene sus vectores una vez por ejecución y compara las 24 consultas etiquetadas del banco mediante similitud coseno. El nivel del ejemplo más cercano es la predicción. En caso de empate se escoge el nivel más económico.

## Ejecución

Se requiere Node 22 o posterior, Google Cloud CLI, Application Default Credentials (ADC), una cuenta con permiso para invocar el modelo y facturación en el proyecto. Habilite Vertex AI y compruebe la disponibilidad regional de `gemini-embedding-001`. La autenticación local con ADC puede configurarse con `gcloud auth application-default login`. El programa invoca la CLI para obtener un token temporal en memoria.

| Variable | Valor |
| --- | --- |
| `VERTEX_PROJECT_ID` | Proyecto GCP al que se atribuyen las solicitudes. |
| `VERTEX_LOCATION` | Ubicación admitida por el modelo. Valor inicial `us-central1`. |
| `ROUTER_EMBEDDING_MODEL` | `gemini-embedding-001`. La implementación utiliza el contrato REST `:predict` y una instancia de texto por solicitud. |
| `ROUTER_EMBEDDING_USD_PER_M_TOKENS` | Tarifa positiva del modelo por un millón de tokens de entrada, si la unidad de su contrato es el token. |
| `ROUTER_EMBEDDING_USD_PER_M_CHARS` | Alternativa para una tarifa por un millón de caracteres facturables. Seleccione una sola unidad y convierta la tarifa a esa escala. |

La consulta de ayuda y las pruebas unitarias se ejecutan sin autenticar en Google ni abrir conexiones a Vertex.

```sh
node scripts/eval-embeddings.mjs
node --test tests/embeddings.test.mjs
```

Con las variables anteriores configuradas, esta orden ejecuta las predicciones de pago y escribe el informe local en JSON.

```sh
node scripts/eval-embeddings.mjs --run > resultados-embeddings.json
```

## Lectura del informe

| Campo | Qué mide |
| --- | --- |
| `accuracyPct`, `correct`, `caseCount` | Aciertos contra las etiquetas del banco. Permiten comparar este clasificador con las reglas sobre los mismos casos. |
| `results[].cosine`, `margin` | Similitud con el prototipo más cercano y diferencia frente a la siguiente clase. Estos valores no son probabilidades calibradas. |
| `meanQueryLatencyMs` | Tiempo medio de la consulta a Vertex y de la decisión local, después de preparar los prototipos. |
| `wallTimeMs` | Tiempo de los nueve prototipos y de las 24 clasificaciones. Excluye la obtención inicial de credenciales. |
| `preparation`, `evaluation` | Solicitudes, tokens informados por el proveedor, unidades facturables y costo estimado de las dos etapas. |
| `totalEmbeddingCostUsd`, `generationRequests` | Suma de los costos de embeddings calculados a la tarifa configurada. Las solicitudes de generación son cero. |

El evaluador envía exclusivamente los ejemplos del banco y los prototipos. Realiza como máximo 33 predicciones secuenciales con la tarea `CLASSIFICATION`, sin reintentos. Cada petición tiene un límite de 15 segundos y el experimento completo, de 180 segundos. Antes de autenticar, contrasta la tarifa con un tope de USD 0,05. Para tarifas por tokens usa la cota conservadora de 2 048 tokens por texto. Para tarifas por caracteres usa la longitud completa de los textos. El costo estimado se calcula a partir de las estadísticas del proveedor. Si falta la unidad elegida, hay truncamiento o falla una llamada, se detiene e informa el costo ya contabilizado. Una llamada cuya respuesta se perdió también puede facturarse.

La demostración del sitio usa reglas o TF-IDF local. Este experimento opera de forma independiente y no altera el costo ni la latencia de esas solicitudes. Los resultados unitarios proceden de vectores controlados. Para obtener precisión, latencia y costo empíricos de Vertex debe ejecutarse el experimento con el proyecto habilitado.

[Referencia de la API](https://cloud.google.com/vertex-ai/generative-ai/docs/model-reference/text-embeddings-api) · [Precios de Google Cloud](https://cloud.google.com/model-garden/pricing) · [Configuración local de ADC](https://cloud.google.com/docs/authentication/set-up-adc-local-dev-environment)
