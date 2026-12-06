# Ejecutar el router con Ollama local

El modo Ollama ejecuta inferencia en el equipo que arranca Nexo Router. Necesita Node 22 o superior, Ollama en ejecución y un modelo instalado para el nivel elegido. La versión web alojada en Sites no puede consultar el Ollama de una computadora personal.

## Preparación en Windows

1. Instale Ollama, abra la aplicación y ejecute `ollama list` en PowerShell para consultar sus modelos.
2. Si desea usar la configuración inicial de Nexo, instale las tres variantes de Qwen que le falten. Las descargas se inician únicamente cuando usted ejecuta los comandos.
3. Descomprima el proyecto. Abra PowerShell en la carpeta que contiene `package.json`.

```powershell
ollama pull qwen2.5:0.5b
ollama pull qwen2.5:1.5b
ollama pull qwen2.5:3b

$env:ROUTER_OLLAMA_ENABLED = "1"
node scripts/build.mjs
node server/node.mjs
```

Abra [Nexo Router local](http://127.0.0.1:8080). En Linux o macOS, la variable se activa con `export ROUTER_OLLAMA_ENABLED=1`. Si Ollama no funciona como servicio de escritorio, puede iniciarlo en otra terminal con `ollama serve`.

| Nivel | Modelo inicial | Variable opcional |
| --- | --- | --- |
| Económico | `qwen2.5:0.5b` | `ROUTER_OLLAMA_ECONOMY_MODEL` |
| Intermedio | `qwen2.5:1.5b` | `ROUTER_OLLAMA_STANDARD_MODEL` |
| Premium | `qwen2.5:3b` | `ROUTER_OLLAMA_PREMIUM_MODEL` |

Puede asignar modelos locales distintos mediante las variables antes de arrancar Node. Indique el identificador completo con su etiqueta y use tres identificadores distintos. Los niveles expresan la política de este ejercicio. El tamaño del modelo, por sí solo, no demuestra que su respuesta sea más precisa. [Catálogo de Qwen2.5](https://ollama.com/library/qwen2.5/tags)

## Reproducir el catálogo ensayado

La prueba con Ollama 0.40.18 usó SmolLM2 de 135 millones de parámetros, Qwen2.5 de 500 millones y Qwen2.5 de 1.500 millones. Para reproducir esa combinación en PowerShell, ejecute lo siguiente desde la carpeta del proyecto con Ollama abierto.

```powershell
ollama pull smollm2:135m
ollama pull qwen2.5:0.5b
ollama pull qwen2.5:1.5b
$env:ROUTER_OLLAMA_ENABLED = "1"
$env:ROUTER_OLLAMA_ECONOMY_MODEL = "smollm2:135m"
$env:ROUTER_OLLAMA_STANDARD_MODEL = "qwen2.5:0.5b"
$env:ROUTER_OLLAMA_PREMIUM_MODEL = "qwen2.5:1.5b"
node scripts/build.mjs
node server/node.mjs
```

El registro contiene las consultas, las respuestas literales, los identificadores SHA-256 de las versiones probadas y los tokens por solicitud. Las etiquetas del registro de modelos pueden cambiar con el tiempo. [Evidencia de inferencia en tres niveles](evidencia/inferencia-ollama-real.json)

## Comprobación desde PowerShell

```powershell
$estado = Invoke-RestMethod http://127.0.0.1:8080/api/status
$estado.ollama.models | Format-Table tier, id, installed

$consulta = @{ prompt = "Explica el jitter en una red de voz"; mode = "ollama"; strategy = "adaptive" }
$resultado = Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8080/api/route -ContentType "application/json" -Body ($consulta | ConvertTo-Json)
$resultado | Select-Object model, answer, inputTokens, outputTokens, latencyMs, providerLatencyMs
```

El estado distingue el servicio inaccesible (`reachable=false`, instalación desconocida) de una lista de modelos incompleta (`reachable=true`, instalación por nivel). `available=true` indica que las tres etiquetas están presentes. Una consulta individual puede usar el nivel instalado aun cuando falten otros. La API devuelve un error si la estrategia selecciona una etiqueta ausente.

## Interpretar el resultado

Ollama informa el conteo de tokens de entrada y salida. Nexo convierte sus nanosegundos de ejecución en milisegundos. `providerLatencyMs` corresponde a la duración total reportada por Ollama. `latencyMs` incluye además la validación, la clasificación y la comunicación con el servicio. `loadDurationMs` y `evalDurationMs` muestran, cuando están disponibles, el tiempo de carga y de generación. `partial=true` indica una salida cortada por longitud.

Los campos de costo, ahorro y comparación monetaria son `null`. Para calcular el costo total de propiedad hacen falta, entre otros datos, el tiempo de uso, el consumo eléctrico y el costo del equipo.

Nexo consulta únicamente `127.0.0.1:11434`. Comprueba las etiquetas y los metadatos locales antes de generar, limita la salida a 1 024 tokens y espera hasta 120 segundos por la generación. El servidor web escucha en loopback cuando se activa este modo. Los modelos permanecen instalados cuando se cierra el router.

## Validación incluida

Desde la raíz, `node --test tests/ollama.test.mjs` prueba las tres rutas, los modelos ausentes, la indisponibilidad y la lectura de tokens y tiempos mediante un servicio HTTP controlado. Para verificar la inferencia con los pesos reales instalados en un equipo, use la consulta de PowerShell anterior y revise la respuesta.

[Modelos instalados](https://docs.ollama.com/api/tags) · [Metadatos del modelo](https://docs.ollama.com/api-reference/show-model-details) · [Generación y métricas](https://docs.ollama.com/api/generate)
