# Comparación real de los clasificadores semantic y balanced

El experimento repite doce consultas con dos versiones del clasificador y la misma política de selección adaptativa. Se busca establecer si cambiar la decisión de ruta modifica el modelo, el costo estimado y la calidad de las respuestas efectivamente generadas.

## Diseño previo a la ejecución

El 24 de noviembre de 2026 a las 21:46 de Lima se fijó el banco de doce casos en `scripts/fixtures/policy-v4-cases.mjs`. La huella SHA-256 es `170e23ac3193512ffb06865dd2b4c359a8b759485589583b40c41ea3f97f936e`. En ese momento ya figuraban cuatro consultas simples, cuatro de generación y cuatro de razonamiento, una referencia por caso y 27 comprobaciones de texto, cantidades, horarios o formato. Se dejó constancia de esa huella antes de probar el banco con las políticas. Los casos se mantienen aparte de los empleados para ajustar el clasificador.

| Variable | Condición |
| --- | --- |
| Entrada | Las dos políticas reciben el mismo prompt por caso. |
| Orden | En los seis casos impares se ejecuta semantic primero. En los seis pares se ejecuta balanced primero. |
| Modelos | SmolLM2 135M, Qwen2.5 0.5B y Qwen2.5 1.5B en Ollama local. |
| Muestreo | Semilla 20261124, temperatura 0, hasta 96 tokens nuevos y contexto de 1 024 tokens. |
| Concurrencia y carga | Una consulta a la vez. Antes de cada llamada se vacía la memoria de modelos y se verifica con `/api/ps`. Se mantiene la caché de archivos del sistema operativo. |
| Comprobación de inferencia | Se envía `cache:false`. El observador exige una generación real, modo Ollama, `providerCalls=1` y `cacheStatus=off`. Compara el hash del texto crudo y ambos conteos de tokens con los devueltos por Nexo. |
| Contratos | Se conserva el cuerpo de generación emitido por la aplicación, incluidos prompt y modelo. El observador habilita el flujo incremental de Ollama y fija exclusivamente los parámetros de muestreo indicados. |
| Política del proceso | El servidor Ollama de la ejecución de referencia usa CPU, un modelo residente, una solicitud simultánea y modo de nube desactivado. |

Los tiempos incluyen la carga y la generación, pero excluyen la descarga previa de los modelos y la orden de vaciar memoria. Los tiempos de la API y del proveedor permiten distinguir diferencias de tamaño de modelo de las variaciones del equipo.

## Resultados de las 24 generaciones

| Indicador medido | semantic, V3 | balanced, V4 |
| --- | ---: | ---: |
| Solicitudes satisfactorias / llamadas observadas al modelo | 12/12 | 12/12 |
| Nivel seleccionado según etiqueta previa | 10 de 12 (83,33 %) | 11 de 12 (91,67 %) |
| Distribución económica, intermedia, premium | 6 / 2 / 4 | 4 / 5 / 3 |
| Controles concretos cumplidos | 10 de 27 | 15 de 27 |
| ROUGE-L F1 medio | 17,72 % | 21,39 % |
| Tokens medidos de entrada y salida | 934 / 648 | 912 / 676 |
| Tiempo medio con carga del modelo | 2,398 s | 2,058 s |
| Importe hipotético para 12 consultas | USD 0,00638650 | USD 0,00697925 |
| Importe hipotético por 1 000 consultas | USD 0,53221 | USD 0,58160 |

Con balanced mejoraron la asignación de niveles y los controles de contenido, y el importe hipotético subió **9,28 %**. Nueve pares usaron el mismo modelo y produjeron exactamente el mismo texto. En cinco respuestas por política se alcanzó el límite de 96 tokens, lo que afecta especialmente las justificaciones largas.

| Caso con cambio de ruta | Ruta semantic → balanced | Qué ocurrió con la respuesta | Diferencia de importe hipotético |
| --- | --- | --- | ---: |
| P05 · reformulación cordial | Económico → intermedio | Pasó de 0 a 3 controles al conservar destinataria y plazo e introducir cortesía. | +USD 0,00060350 |
| P08 · traducción de la confirmación | Económico → intermedio | Pasó de 1 a 3 controles. La segunda respuesta tradujo la frase al inglés y conservó la hora. | +USD 0,00032425 |
| P12 · duración de una interrupción | Premium → intermedio | V4 quedó por debajo del nivel de referencia. Ambas respuestas agotaron el límite de salida y fallaron los tres controles. | −USD 0,00033500 |

Las dos promociones a intermedio aumentaron el importe más de lo que lo redujo la salida de premium. El equipo registró un pico muestreado de RSS de 1 090,37 MiB durante el ensayo.

## Cómo reproducir

Utilice el mismo esquema de loopback del ensayo paralelo, con Ollama en el puerto 11435, Nexo en 18614 y el observador temporal en 11434. Detenga el Ollama predeterminado del puerto 11434 durante la prueba y prepare los tres modelos indicados en el almacén del servicio de 11435. [Preparación local](experimento-paralelo.md)

**Terminal 1. Servicio de modelos**

```sh
OLLAMA_HOST=127.0.0.1:11435 OLLAMA_NO_CLOUD=1 OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_NUM_PARALLEL=1 OLLAMA_CONTEXT_LENGTH=1024 ollama serve
```

**Terminal 2. Sitio**

```sh
node scripts/build.mjs
ROUTER_OLLAMA_ENABLED=1 ROUTER_OLLAMA_ECONOMY_MODEL=smollm2:135m ROUTER_OLLAMA_STANDARD_MODEL=qwen2.5:0.5b ROUTER_OLLAMA_PREMIUM_MODEL=qwen2.5:1.5b node server/node.mjs --port 18614
```

**Terminal 3. Ensayo**

```sh
node --test tests/experiment-policies.test.mjs
node scripts/experiment-policies.mjs --run resultado-politicas.json
```

El proceso de prueba inicia el observador, comprueba el SHA-256 del banco y confirma que el código de ambos clasificadores se mantiene estable. Las políticas se ejecutan incluso cuando seleccionan el mismo modelo. Un error de inferencia o de verificación se conserva y deja el par incompleto. El informe guarda las respuestas originales, las horas, sus hashes, los tokens y las versiones de los modelos. Al concluir, cierre el servidor de modelos y el sitio que inició.

## Cómo interpretar las métricas

- La exactitud del router es la proporción de consultas cuyo nivel seleccionado coincide con la etiqueta fijada. Un fallo cuenta dentro del denominador general.
- ROUGE-L F1 mide coincidencias léxicas con la referencia. Los controles se evalúan por separado en cada respuesta satisfactoria. La presencia de un número o nombre no prueba que el razonamiento sea válido.
- La valoración utiliza los tokens de entrada y salida que informó Ollama para cada consulta. Se les aplican las tarifas globales de Gemini, verificadas el 24 de noviembre de 2026. Los tokenizadores y las respuestas de ambos proveedores pueden diferir. El costo efectivo de energía y equipo permanece sin medir. [Catálogo de referencia](../infra/catalogo-vertex-global.json)
- Se reportan por separado las consultas que cambian de modelo y los pares que usaron el mismo modelo. El cambio porcentual del costo es `100 × (costo_semantic − costo_balanced) / costo_semantic`. Solo se calcula cuando hay doce pares completos.

La comparación se limita a doce consultas intencionales, una sola semilla y una referencia por caso. El mayor valor del informe reside en poder inspeccionar dónde cambió la decisión y qué ocurrió con el contenido de la respuesta. [Evidencia de inferencia](evidencia/experimento-politicas-v4.json)
