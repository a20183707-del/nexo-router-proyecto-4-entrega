# Controles FinOps de la API V3

Las siguientes políticas controlan el costo o el número de generaciones en una petición de texto. El informe FinOps compara estrategias sobre seis consultas emparejadas. [Informe FinOps](informe-finops.md) · [Experimento paralelo](experimento-paralelo.md)

| Control | Comportamiento ejecutable | Evidencia |
| --- | --- | --- |
| Selección de nivel | Se puede comparar la política adaptativa con cada nivel fijo y cambiar ambos umbrales. | [Evaluación ciega](evaluacion-ciega-v3.md) |
| Tope por consulta en Vertex | Primero se cuentan tokens. La entrada al precio completo más el máximo de salida permitido debe ser ≤ USD 0,05. Si se supera, el router rechaza la petición antes de generarla. | [Adaptador y validación](../server/api.mjs) |
| Profundidad | En los tres modelos Gemini del catálogo global, se reservan 384 tokens para tareas simples y 768 para generación. El nivel de razonamiento solicitado es LOW, o MINIMAL para una tarea simple con Flash-Lite. En razonamiento complejo se conserva la configuración de pensamiento del proveedor y el máximo es 1.024 tokens. El catálogo admite otros IDs sin enviar ajustes de pensamiento incompatibles. | [Pruebas de contrato](../tests/cost-controls.test.mjs) · [Referencia de inferencia](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/models/inference) |
| Entrada reutilizada por Gemini | El router lee `cachedContentTokenCount` si el proveedor lo informa. Valora esos tokens con `cachedInputRate` y el resto de la entrada con la tarifa regular. Si el catálogo omite la tarifa de caché utiliza el precio completo. No contrata almacenamiento explícito de contexto. | [Catálogo con fecha, URLs y tarifas](../infra/catalogo-vertex-global.json) · [Metadatos de uso](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/v1beta1/GenerateContentResponse) |

## Caché privada de respuesta

Es opcional para Ollama y el proveedor en vivo. Una coincidencia exacta de texto, sesión, identidad, modo, modelo, configuración de selección y credenciales reutiliza una respuesta completa durante un máximo de cinco minutos en la misma instancia. Ollama requiere el digest del modelo instalado. El límite por instancia es 128 respuestas. Las respuestas parciales, errores y respuestas de más de 20.000 caracteres quedan fuera. Una instancia nueva empieza vacía. Dos solicitudes que llegan antes de concluir la primera pueden generar en paralelo.

**Medición con Ollama.** En tres peticiones HTTP se ejecutaron dos inferencias. La segunda petición de la sesión A reutilizó la primera respuesta en 18,11 ms. La petición equivalente en la sesión B volvió a invocar el modelo. El contenido ilustra un costo de esta estrategia: la primera generación respondió «9» a «7 más 4» y la caché repitió el error. La segunda sesión generó «11». La caché conserva la salida original y su ID; no valida su exactitud. [Registro de las tres respuestas](evidencia/cache-v3.json)

Reproducción con un servidor local de Nexo y Ollama habilitado:

```sh
node scripts/check-cache.mjs --execute http://127.0.0.1:8080 cache-observada.json
```

En un acierto, `providerCalls`, `inputTokens` y `outputTokens` son cero para esa solicitud. `originalUsage` identifica la ejecución inicial. En el proveedor tarifado, el costo incremental estimado de inferencia es cero. El costo de servir la respuesta desde Cloud Run, la energía local y los cargos facturados requieren medición por separado.
