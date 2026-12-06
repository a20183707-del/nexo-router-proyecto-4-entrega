# Experimento de generación concurrente con tres modelos

El banco contrasta las estrategias adaptativa y premium fija de Nexo sobre los mismos seis casos. Cada política procesa dos lotes consecutivos de tres consultas simultáneas, una simple, una de redacción y una de razonamiento por lote. Se incluyen telecomunicaciones y situaciones generales. Las referencias y las comprobaciones de nombres, horas, cantidades y costos se fijaron antes de generar respuestas. El informe incluye la huella SHA-256 del archivo de casos.

## Condiciones de ejecución

Se necesitan Node 22 o superior, Ollama y tres modelos locales instalados. La demostración y el sitio alojado en Sites no intervienen. El experimento utiliza tres servicios enlazados exclusivamente a la dirección de loopback.

| Servicio | Puerto | Función |
| --- | --- | --- |
| Ollama real | 11435 | Ejecuta los modelos. |
| Observador temporal del ensayo | 11434 | Registra el momento en que un modelo entrega fragmentos de su respuesta y devuelve el contrato JSON habitual de Ollama al sitio. |
| API local de Nexo | 18614 | Recibe cada consulta en `POST /api/route` y usa el clasificador por reglas. |

Use una sesión de prueba dedicada. Libere el puerto 11434 antes de iniciar el observador. En Linux o macOS se puede reproducir la configuración desde la raíz del proyecto.

**Terminal 1. Servicio Ollama**

```sh
OLLAMA_HOST=127.0.0.1:11435 OLLAMA_NO_CLOUD=1 OLLAMA_MAX_LOADED_MODELS=3 OLLAMA_NUM_PARALLEL=3 OLLAMA_CONTEXT_LENGTH=1024 ollama serve
```

Se requieren `smollm2:135m`, `qwen2.5:0.5b` y `qwen2.5:1.5b`. Use un almacén que ya los tenga instalados. Si debe descargarlos primero, obtenga cada etiqueta con `ollama pull` para el servicio del puerto 11435. La medición empieza después de instalar los pesos.

**Terminal 2. Sitio**

```sh
node scripts/build.mjs
ROUTER_OLLAMA_ENABLED=1 ROUTER_OLLAMA_ECONOMY_MODEL=smollm2:135m ROUTER_OLLAMA_STANDARD_MODEL=qwen2.5:0.5b ROUTER_OLLAMA_PREMIUM_MODEL=qwen2.5:1.5b node server/node.mjs --port 18614
```

**Terminal 3. Medición**

```sh
node --test tests/experiment-parallel.test.mjs
node scripts/experiment-parallel.mjs --run resultados-paralelos.json
```

El programa inicia y cierra el observador de 11434. Al terminar, cierre los otros dos procesos que inició. El informe devuelve un código de salida distinto de cero si falta alguna respuesta o no se observa intercalación entre modelos. Los parámetros de Ollama corresponden a la configuración del proceso lanzado por el operador. El equipo puede limitar el número real de modelos residentes o los procesos simultáneos.

## Resultados registrados

| Indicador | Adaptativa | Premium fija |
| --- | ---: | ---: |
| Respuestas satisfactorias | 6 de 6 | 6 de 6 |
| Selecciones del nivel de referencia | 6 de 6 | 2 de 6 |
| ROUGE-L F1 medio | 17,71 % | 21,52 % |
| Controles literales cumplidos | 11 de 15 | 12 de 15 |
| Tokens de entrada y de salida | 389 y 507 | 375 y 640 |
| Tiempo del bloque / latencia media por solicitud | 15,78 s / 4,79 s | 18,35 s / 5,42 s |
| Respuestas por segundo | 0,380 | 0,327 |
| Importe hipotético de las seis consultas | USD 0,004457 | USD 0,008430 |
| Importe hipotético proyectado a 1 000 consultas | USD 0,74283 | USD 1,40500 |

El escenario global de Vertex AI reduce el importe calculado en USD 0,003973 (47,13 %) para estas seis consultas al usar la estrategia adaptativa. La política fija obtuvo mayor coincidencia léxica. En esta ejecución se registraron cuatro secuencias de emisiones intercaladas entre modelos distintos, tres modelos residentes y un pico muestreado de RSS de 1 999,5 MiB.

## Cómo se observa la concurrencia

El observador conserva el modelo, la consulta, opciones de generación y límite de salida de la API del sitio. Para poder fechar las emisiones cambia el campo `stream` al invocar el daemon real. Lee NDJSON, registra cada fragmento de texto no vacío y reúne la respuesta final con sus conteos y tiempos nativos. El reloj monotónico del cliente y el del observador pertenecen al mismo proceso.

- `maxConcurrentHttp` mide cuántas solicitudes del cliente estuvieron pendientes al mismo tiempo.
- `psSamples` registra los modelos residentes observados en `/api/ps`. La muestra de memoria residente de Ollama proviene de `size`. En Linux se suma además el RSS de los procesos Ollama del usuario en el equipo dedicado. El RSS puede contar páginas compartidas más de una vez. La prueba cancela peticiones cuando las lecturas exceden 3 584 MiB o la memoria libre del sistema cae por debajo de 768 MiB.
- `overlap.examples` contiene secuencias A–B–A entre dos modelos diferentes. Un fragmento de B llegó estrictamente entre dos fragmentos de A. Constituye evidencia de generación intercalada a nivel de aplicación. Los tiempos de llegada pueden incluir buffering y no permiten medir simultaneidad de instrucciones CPU.
- `overlap.crossModelInterleaving` requiere al menos una de esas secuencias. La estrategia premium fija puede ejecutar solicitudes concurrentes con un solo modelo.

## Calidad, costo y límites

La exactitud de routing compara el nivel elegido con la etiqueta previa, por consulta. ROUGE-L F1 mide coincidencias léxicas con la referencia. Los controles individuales verifican expresiones y números; no juzgan por sí solos si la conclusión es correcta. Las respuestas y los fallos se conservan para la revisión humana.

El throughput se calcula como respuestas satisfactorias entre segundos del bloque completo de seis llamadas. Las latencias individuales solapadas no se suman como duración del bloque. Antes de cada política se descargan los modelos de la memoria de Ollama y se verifica que `/api/ps` quede vacío. El segundo lote puede conservar modelos residentes. La caché de archivos del sistema operativo se mantiene durante toda la comparación.

| Nivel local | Tarifa global de entrada (USD/millón) | Tarifa global de salida (USD/millón) |
| --- | ---: | ---: |
| Económico · Gemini 3.1 Flash-Lite | 0,25 | 1,50 |
| Intermedio · Gemini 3.5 Flash | 1,50 | 9,00 |
| Premium · Gemini 3.1 Pro Preview | 2,00 | 12,00 |

Para cada respuesta se multiplican sus tokens reales de entrada y de salida por las tarifas del nivel elegido. Se usan las tarifas globales de texto estándar, sin caché y en contexto corto de `infra/catalogo-vertex-global.json`, comprobadas el 24 de noviembre de 2026. Transferir a Gemini los conteos que produjo Ollama es una hipótesis económica: sus tokenizadores y respuestas pueden diferir. La prueba se ejecutó en CPU local. [Precios de Vertex AI](https://cloud.google.com/model-garden/pricing?hl=es-419) Ollama no factura por token. La energía, el uso del equipo y el ahorro monetario efectivo no se midieron. El banco tiene seis casos intencionales, una repetición, orden fijo y generación sin semilla fija.

Para revalorizar la evidencia sin ejecutar inferencias, use `node scripts/experiment-parallel.mjs --reprice resultados-paralelos.json`. Se actualizan solo el catálogo y los importes derivados del escenario.

La evidencia de la ejecución se distribuye en `docs/evidencia/experimento-paralelo-v3.json`.
